import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  calculateSale,
  isDiscountAllowed,
  MAX_PRICE_CENTS,
  settlePayments,
  sumCents,
  type CreateVenta,
  type Venta,
  type VentaQuery,
  type VentaSummary,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { StockService } from '../catalogo/stock.service';
import { ComprobantesService } from '../facturacion/comprobantes.service';
import { EmisionService } from '../facturacion/emision.service';
import { Prisma } from '../generated/prisma/client';
import { DevolucionesService } from '../pagos/devoluciones.service';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';
import { maxDiscountPercent } from './cajas.service';
import type { PreparedSale } from './prepared-sale';
import { TurnosService } from './turnos.service';

const PAGE_SIZE = 50;
/** Las ventas de una misma sucursal se guardan de a una: con varias cajas hay que esperar. */
export const SALE_TRANSACTION = { maxWait: 10_000, timeout: 20_000 };

export const summaryInclude = {
  usuario: true,
  voidedBy: true,
  pagos: { orderBy: { method: 'asc' } },
  cobroQr: { select: { refundStatus: true, refundError: true, resolvedAt: true } },
} satisfies Prisma.VentaInclude;
const detailInclude = {
  ...summaryInclude,
  sucursal: true,
  items: { orderBy: { position: 'asc' } },
} satisfies Prisma.VentaInclude;

/** De dónde sale la venta: turno, usuario y cobro. */
export type SaleOrigin = Pick<ActiveSession, 'comercioId' | 'sucursalId' | 'currentUserId'> & {
  sucursal: { salesPoint: number | null };
  turnoId: string;
  requestId: string;
};

type SummaryRow = Prisma.VentaGetPayload<{ include: typeof summaryInclude }>;

function toDevolucion(cobro: SummaryRow['cobroQr']): VentaSummary['devolucion'] {
  if (!cobro?.refundStatus) return null;
  // Una que falló y se arregló a mano ya no necesita nada.
  if (cobro.resolvedAt) return { status: 'HECHA', error: null };
  return { status: cobro.refundStatus, error: cobro.refundError };
}

export function toSummary(row: SummaryRow): VentaSummary {
  return {
    id: row.id,
    number: row.number,
    createdAt: row.createdAt.toISOString(),
    userName: row.usuario.name,
    totalCents: row.totalCents,
    payments: row.pagos.map(({ method, amountCents, receivedCents }) => ({
      method,
      amountCents,
      receivedCents,
    })),
    qr: row.cobroQr
      ? 'CONFIRMADO'
      : row.pagos.some(({ method }) => method === 'QR')
        ? 'MANUAL'
        : null,
    devolucion: toDevolucion(row.cobroQr),
    voided: row.voidedAt && {
      at: row.voidedAt.toISOString(),
      userName: row.voidedBy?.name ?? '',
      reason: row.voidReason ?? '',
    },
  };
}

@Injectable()
export class VentasService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly turnos: TurnosService,
    private readonly stock: StockService,
    private readonly comprobantes: ComprobantesService,
    private readonly emision: EmisionService,
    private readonly devoluciones: DevolucionesService,
  ) {}

  /** Guarda la venta completa o nada. Con un `requestId` repetido devuelve la ya guardada. */
  async create(session: ActiveSession, input: CreateVenta): Promise<Venta> {
    const findSaved = () =>
      this.tenant.db.venta.findFirst({
        where: { requestId: input.requestId },
        select: { id: true },
      });
    const saved = await findSaved();
    if (saved) return this.get(session, saved.id);

    const turno = await this.turnos.findOpen(session);
    try {
      const id = await this.save(session, turno.id, input);
      // La factura se pide después de guardar: si ARCA falla, la venta ya está.
      void this.emision.run(session.comercioId);
      return await this.get(session, id);
    } catch (error) {
      // Dos pedidos iguales a la vez: el segundo choca con la clave única del primero.
      const isRepeated =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      const first = isRepeated ? await findSaved() : null;
      if (first) return this.get(session, first.id);
      throw error;
    }
  }

  private save(session: ActiveSession, turnoId: string, input: CreateVenta): Promise<string> {
    return this.tenant.db.$transaction(async (tx) => {
      await this.turnos.lock(tx, turnoId);
      const sale = await this.prepare(tx, session, input);
      return this.persist(tx, { ...session, turnoId, requestId: input.requestId }, sale);
    }, SALE_TRANSACTION);
  }

  /** Controla precios, descuentos y pagos, y deja la venta calculada. No guarda nada. */
  async prepare(
    db: Pick<TenantTx, 'producto' | 'datosFiscales'>,
    session: ActiveSession,
    input: CreateVenta,
  ): Promise<PreparedSale> {
    const productos = new Map(
      (
        await db.producto.findMany({
          where: { id: { in: input.items.map((item) => item.productoId) } },
        })
      ).map((producto) => [producto.id, producto]),
    );
    const items = input.items.map((item) => {
      const producto = productos.get(item.productoId);
      if (!producto) throw new NotFoundException('No encontramos uno de los productos.');
      if (!producto.isActive) {
        throw new ConflictException(`"${producto.name}" ya no está a la venta.`);
      }
      if (producto.priceCents !== item.unitPriceCents) {
        throw new ConflictException(
          `Cambió el precio de "${producto.name}". Revisá el total antes de cobrar.`,
        );
      }
      return { ...item, producto };
    });

    const sale = calculateSale(items, input.discount);
    if (sale.totalCents === 0) throw new BadRequestException('El total no puede ser cero.');
    if (sumCents(sale.lines.map((line) => line.grossCents)) > MAX_PRICE_CENTS) {
      throw new BadRequestException('El total de la venta es demasiado alto.');
    }
    const maxPercent = maxDiscountPercent(session);
    if (maxPercent !== null && !isDiscountAllowed(sale, maxPercent)) {
      throw new ForbiddenException(
        `Tu descuento máximo es ${maxPercent.toLocaleString('es-AR')} %. Pedile a un encargado.`,
      );
    }
    const settlement = settlePayments(sale.totalCents, input.payments);
    if (settlement.missingCents > 0) throw new BadRequestException('El pago no cubre el total.');
    if (settlement.isOverpaid) {
      throw new BadRequestException('Los pagos superan el total. Solo el efectivo da vuelto.');
    }
    await this.comprobantes.checkCustomer(db, session, sale.totalCents, input.customer);
    return {
      items: items.map(({ producto, quantity, unitPriceCents }, position) => ({
        productoId: producto.id,
        name: producto.name,
        quantity,
        unitPriceCents,
        costCents: producto.costCents,
        ivaRate: producto.ivaRate,
        discountCents: sale.lines[position]?.discountCents ?? 0,
        totalCents: sale.lines[position]?.totalCents ?? 0,
      })),
      subtotalCents: sale.subtotalCents,
      discountCents: sale.discountCents,
      totalCents: sale.totalCents,
      payments: settlement.payments,
      customer: input.customer,
    };
  }

  /**
   * Guarda una venta ya calculada, con el turno bloqueado por quien llama. No la vuelve a
   * controlar: puede ser un QR que el cliente ya pagó.
   */
  async persist(tx: TenantTx, origin: SaleOrigin, sale: PreparedSale): Promise<string> {
    const { comercioId, sucursalId, currentUserId: usuarioId, turnoId, requestId } = origin;
    const { items, payments, subtotalCents, discountCents, totalCents } = sale;
    const { lastSaleNumber: number } = await tx.sucursal.update({
      where: { id: sucursalId },
      data: { lastSaleNumber: { increment: 1 } },
      select: { lastSaleNumber: true },
    });
    const { id: ventaId } = await tx.venta.create({
      data: {
        comercioId,
        sucursalId,
        turnoId,
        usuarioId,
        requestId,
        number,
        subtotalCents,
        discountCents,
        totalCents,
      },
    });
    await tx.ventaItem.createMany({
      data: items.map((item, position) => ({ ...item, comercioId, ventaId, position })),
    });
    await tx.ventaPago.createMany({
      data: payments.map((payment) => ({ ...payment, comercioId, ventaId })),
    });
    await tx.movimientoCaja.createMany({
      data: payments.map(({ method, amountCents }) => ({
        comercioId,
        turnoId,
        ventaId,
        usuarioId,
        type: 'VENTA' as const,
        method,
        amountCents,
      })),
    });
    await this.stock.change(tx, origin, {
      sucursalId,
      mode: 'SUMAR',
      type: 'VENTA',
      reason: `Venta ${number}`,
      items: items.map(({ productoId, quantity }) => ({ productoId, quantity: `-${quantity}` })),
    });
    await this.comprobantes.createForVenta(tx, origin, { ventaId, totalCents }, sale.customer);
    return ventaId;
  }

  async list(session: ActiveSession, { before }: VentaQuery): Promise<VentaSummary[]> {
    const turno = await this.turnos.findOpen(session);
    const rows = await this.tenant.db.venta.findMany({
      where: { turnoId: turno.id, ...(before ? { number: { lt: before } } : {}) },
      include: summaryInclude,
      orderBy: { number: 'desc' },
      take: PAGE_SIZE,
    });
    return rows.map(toSummary);
  }

  get(session: ActiveSession, id: string): Promise<Venta> {
    return this.find(session, { id, sucursalId: session.sucursalId });
  }

  /** El encargado con sucursal asignada solo ve las de la suya. */
  getForPanel(session: ActiveSession, id: string): Promise<Venta> {
    const { sucursalId } = session.currentUser;
    return this.find(session, { id, ...(sucursalId ? { sucursalId } : {}) });
  }

  private async find(
    session: ActiveSession,
    where: { id: string; sucursalId?: string },
  ): Promise<Venta> {
    const { id } = where;
    const row = await this.tenant.db.venta.findFirst({ where, include: detailInclude });
    if (!row) throw new NotFoundException('No encontramos esa venta.');
    return {
      ...toSummary(row),
      comercioName: session.comercio.name,
      sucursalName: row.sucursal.name,
      sucursalAddress: row.sucursal.address,
      items: row.items.map((item) => ({
        name: item.name,
        quantity: item.quantity.toFixed(),
        unitPriceCents: item.unitPriceCents,
        discountCents: item.discountCents,
        totalCents: item.totalCents,
      })),
      subtotalCents: row.subtotalCents,
      discountCents: row.discountCents,
      changeCents: sumCents(row.pagos.map((pago) => pago.receivedCents - pago.amountCents)),
      ...(await this.comprobantes.findForVenta(id)),
    };
  }

  async void(session: ActiveSession, id: string, reason: string): Promise<Venta> {
    // Se controla el rol de quien atiende: el encargado puede anular con su PIN en la caja.
    if (session.currentUser.role === 'CAJERO') {
      throw new ForbiddenException('Solo un encargado o el dueño puede anular una venta.');
    }
    const { comercioId, sucursalId, currentUserId: usuarioId } = session;
    const found = await this.tenant.db.venta.findFirst({ where: { id, sucursalId } });
    if (!found) throw new NotFoundException('No encontramos esa venta.');
    const refund = await this.tenant.db.$transaction(async (tx) => {
      await this.turnos.lock(tx, found.turnoId);
      // Con el turno bloqueado, dos anulaciones simultáneas pasan de a una.
      const { count } = await tx.venta.updateMany({
        where: { id, status: 'CONFIRMADA' },
        data: {
          status: 'ANULADA',
          voidedAt: new Date(),
          voidedById: usuarioId,
          voidReason: reason,
        },
      });
      if (count === 0) throw new ConflictException('Esa venta ya está anulada.');
      const pagos = await tx.ventaPago.findMany({ where: { ventaId: id } });
      await tx.movimientoCaja.createMany({
        data: pagos.map(({ method, amountCents }) => ({
          comercioId,
          turnoId: found.turnoId,
          ventaId: id,
          usuarioId,
          type: 'ANULACION' as const,
          method,
          amountCents: -amountCents,
        })),
      });
      const items = await tx.ventaItem.findMany({ where: { ventaId: id } });
      await this.stock.change(tx, session, {
        sucursalId,
        mode: 'SUMAR',
        type: 'ANULACION',
        reason: `Anulación de la venta ${found.number}: ${reason}`,
        items: items.map(({ productoId, quantity }) => ({
          productoId,
          quantity: quantity.toFixed(),
        })),
      });
      await this.comprobantes.voidForVenta(tx, id);
      return this.devoluciones.requestForVenta(tx, id, usuarioId);
    }, SALE_TRANSACTION);
    void this.emision.run(comercioId);
    // Si falla no se pierde: queda pedida y se reintenta.
    if (refund) await this.devoluciones.run(refund);
    return this.get(session, id);
  }
}
