import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { PagoParaResolver } from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { EmisionService } from '../facturacion/emision.service';
import { Prisma } from '../generated/prisma/client';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { PreparedSaleSchema } from '../ventas/prepared-sale';
import { TurnosService } from '../ventas/turnos.service';
import { SALE_TRANSACTION, VentasService } from '../ventas/ventas.service';
import { findMismatch } from './cobros-qr.service';
import { CuentasService } from './cuentas.service';
import { DevolucionesService } from './devoluciones.service';
import { describeMpError, MpError } from './mercado-pago/mp-error';

const include = {
  sucursal: true,
  usuario: true,
  venta: true,
  turno: { include: { caja: true } },
} satisfies Prisma.CobroQrInclude;
type Row = Prisma.CobroQrGetPayload<{ include: typeof include }>;

const ALREADY_DONE = 'Ese pago ya se resolvió o tiene una devolución en curso.';

/** Lo que necesita que alguien decida: pagos sin venta y devoluciones que no salieron. */
const unresolved = {
  resolvedAt: null,
  OR: [{ status: 'PARA_RESOLVER' }, { refundStatus: { in: ['PENDIENTE', 'FALLIDA'] } }],
} satisfies Prisma.CobroQrWhereInput;

@Injectable()
export class ParaResolverService {
  private readonly logger = new Logger(ParaResolverService.name);

  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly cuentas: CuentasService,
    private readonly devoluciones: DevolucionesService,
    private readonly turnos: TurnosService,
    private readonly ventas: VentasService,
    private readonly emision: EmisionService,
  ) {}

  async list(session: ActiveSession): Promise<PagoParaResolver[]> {
    const rows = await this.tenant.db.cobroQr.findMany({
      where: { ...unresolved, ...ownSucursal(session) },
      include,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map(toPago);
  }

  /** Guarda la venta que se pagó, en el turno abierto de la misma caja. */
  async saveSale(session: ActiveSession, id: string): Promise<PagoParaResolver[]> {
    const row = await this.find(session, id);
    if (row.status !== 'PARA_RESOLVER' || row.refundStatus) {
      throw new ConflictException(ALREADY_DONE);
    }
    await this.checkPaid(row);
    const { caja } = row.turno;
    const turno = await this.tenant.db.turnoCaja.findFirst({
      where: { cajaId: caja.id, closedAt: null },
    });
    if (!turno) {
      throw new ConflictException(`Para guardar la venta, abrí primero la caja "${caja.name}".`);
    }
    const { comercioId, sucursalId, usuarioId, requestId, sucursal } = row;
    await this.tenant.db.$transaction(async (tx) => {
      await this.turnos.lock(tx, turno.id);
      const { count } = await tx.cobroQr.updateMany({
        where: { id, status: 'PARA_RESOLVER', resolvedAt: null, refundStatus: null },
        data: {
          status: 'PAGADO',
          resolvedAt: new Date(),
          resolvedById: session.currentUserId,
          resolution: 'Se guardó la venta',
        },
      });
      if (count === 0) throw new ConflictException(ALREADY_DONE);
      const ventaId = await this.ventas.persist(
        tx,
        {
          comercioId,
          sucursalId,
          currentUserId: usuarioId,
          sucursal,
          turnoId: turno.id,
          requestId,
        },
        PreparedSaleSchema.parse(row.sale),
      );
      await tx.cobroQr.update({ where: { id }, data: { ventaId } });
    }, SALE_TRANSACTION);
    void this.emision.run(comercioId);
    return this.list(session);
  }

  /** Pide la devolución, o la reintenta si había fallado. */
  async refund(session: ActiveSession, id: string): Promise<PagoParaResolver[]> {
    await this.find(session, id);
    const { count } = await this.tenant.db.cobroQr.updateMany({
      where: {
        id,
        resolvedAt: null,
        OR: [{ status: 'PARA_RESOLVER', refundStatus: null }, { refundStatus: 'FALLIDA' }],
      },
      data: {
        refundStatus: 'PENDIENTE',
        refundError: null,
        resolvedById: session.currentUserId,
      },
    });
    if (count === 0) throw new ConflictException(ALREADY_DONE);
    await this.devoluciones.run(id);
    return this.list(session);
  }

  /** Se arregló por fuera del sistema. Queda quién lo cerró y qué hizo. */
  async dismiss(
    session: ActiveSession,
    id: string,
    resolution: string,
  ): Promise<PagoParaResolver[]> {
    await this.find(session, id);
    const { count } = await this.tenant.db.cobroQr.updateMany({
      where: {
        id,
        resolvedAt: null,
        OR: [{ status: 'PARA_RESOLVER', refundStatus: null }, { refundStatus: 'FALLIDA' }],
      },
      data: { resolvedAt: new Date(), resolvedById: session.currentUserId, resolution },
    });
    if (count === 0) throw new ConflictException(ALREADY_DONE);
    return this.list(session);
  }

  private async checkPaid(row: Row): Promise<void> {
    const api = await this.cuentas.getApi();
    if (!api || !row.orderId) {
      throw new ConflictException('La cuenta de Mercado Pago no está conectada.');
    }
    try {
      const order = await api.getOrder(row.orderId);
      const problem =
        order.status === 'processed'
          ? findMismatch(row, order)
          : 'El pago ya no figura acreditado en Mercado Pago.';
      if (problem) throw new ConflictException(`${problem} No se puede guardar la venta.`);
    } catch (error) {
      if (!(error instanceof MpError)) throw error;
      this.logger.warn(`Consultar el cobro ${row.id}: ${describeMpError(error)}`);
      throw new ConflictException(`${error.message} Probá de nuevo en un momento.`);
    }
  }

  private async find(session: ActiveSession, id: string): Promise<Row> {
    const row = await this.tenant.db.cobroQr.findFirst({
      where: { id, ...unresolved, ...ownSucursal(session) },
      include,
    });
    if (!row) throw new NotFoundException('Ese pago ya no está para resolver.');
    return row;
  }
}

/** Un encargado con sucursal asignada solo resuelve lo de la suya. */
const ownSucursal = ({ currentUser }: ActiveSession) =>
  currentUser.sucursalId ? { sucursalId: currentUser.sucursalId } : {};

function toPago(row: Row): PagoParaResolver {
  return {
    id: row.id,
    kind: row.status === 'PARA_RESOLVER' ? 'PAGO_SIN_VENTA' : 'DEVOLUCION',
    createdAt: row.createdAt.toISOString(),
    amountCents: row.amountCents,
    sucursalName: row.sucursal.name,
    cajaName: row.turno.caja.name,
    userName: row.usuario.name,
    ventaNumber: row.venta?.number ?? null,
    items: PreparedSaleSchema.parse(row.sale).items.map(({ name, quantity }) => ({
      name,
      quantity,
    })),
    error: row.refundError ?? row.error,
    refundStatus: row.refundStatus,
  };
}
