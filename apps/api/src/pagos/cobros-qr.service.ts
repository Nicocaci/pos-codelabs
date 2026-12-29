import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { toCents, type CobroQr, type CreateVenta } from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { EmisionService } from '../facturacion/emision.service';
import { Prisma, type CobroQr as Row } from '../generated/prisma/client';
import { TenantContext } from '../tenant/tenant-context';
import { TenantJobsService } from '../tenant/tenant-jobs.service';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { CajasService } from '../ventas/cajas.service';
import { PreparedSaleSchema } from '../ventas/prepared-sale';
import { TurnosService } from '../ventas/turnos.service';
import { SALE_TRANSACTION, VentasService } from '../ventas/ventas.service';
import { CuentasService } from './cuentas.service';
import { DevolucionesService } from './devoluciones.service';
import type { MpApi, MpOrder } from './mercado-pago/mp-api';
import { describeMpError, MpError } from './mercado-pago/mp-error';

/** Alcanza para que el cliente pague y no deja la caja trabada mucho tiempo. */
const EXPIRATION_MINUTES = 5;
/** Con el QR en pantalla, cada cuánto se le pregunta a Mercado Pago como máximo. */
const CHECK_INTERVAL_MS = 4000;
/** Un cobro sin order después de esto quedó a mitad de camino: nadie vio su QR. */
const ABANDONED_MS = 60_000;

const NOT_FOUND = 'No encontramos ese cobro.';

/**
 * Cobros con QR dinámico. La venta queda calculada desde el principio, pero se guarda recién
 * cuando la order figura pagada en Mercado Pago. Los avisos del webhook solo adelantan esa
 * consulta: nunca alcanzan para dar por pagada una venta.
 */
@Injectable()
export class CobrosQrService {
  private readonly logger = new Logger(CobrosQrService.name);

  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly context: TenantContext,
    private readonly jobs: TenantJobsService,
    private readonly cuentas: CuentasService,
    private readonly cajas: CajasService,
    private readonly turnos: TurnosService,
    private readonly ventas: VentasService,
    private readonly emision: EmisionService,
    private readonly devoluciones: DevolucionesService,
  ) {}

  /** Con un `requestId` repetido devuelve el cobro que ya se había empezado. */
  async start(session: ActiveSession, input: CreateVenta): Promise<CobroQr> {
    const { requestId } = input;
    const saved = await this.tenant.db.cobroQr.findFirst({ where: { requestId } });
    if (saved) return this.toCobro(session, saved);

    const amountCents = input.payments.find(({ method }) => method === 'QR')?.amountCents;
    if (!amountCents) throw new BadRequestException('Falta el importe que se paga con QR.');
    const turno = await this.turnos.findOpen(session);
    const { id: cajaId } = await this.cajas.current(session);
    const { mpPosId } = await this.tenant.db.caja.findUniqueOrThrow({ where: { id: cajaId } });
    const api = await this.cuentas.getApi();
    if (!api || !mpPosId) {
      throw new ConflictException('Esta caja no tiene Mercado Pago conectado.');
    }

    let row: Row;
    try {
      row = await this.tenant.db.$transaction(async (tx) => {
        // Con el turno bloqueado, un cierre simultáneo ve este cobro o lo rechaza.
        await this.turnos.lock(tx, turno.id);
        const sale = await this.ventas.prepare(tx, session, input);
        return tx.cobroQr.create({
          data: {
            comercioId: session.comercioId,
            sucursalId: session.sucursalId,
            turnoId: turno.id,
            usuarioId: session.currentUserId,
            requestId,
            amountCents,
            sale,
            expiresAt: new Date(Date.now() + EXPIRATION_MINUTES * 60_000),
          },
        });
      }, SALE_TRANSACTION);
    } catch (error) {
      const isRepeated =
        error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      const first = isRepeated
        ? await this.tenant.db.cobroQr.findFirst({ where: { requestId } })
        : null;
      if (first) return this.toCobro(session, first);
      throw error;
    }

    try {
      const order = await this.createOrder(api, row, mpPosId, session.comercio.name);
      const qrData = order.type_response?.qr_data;
      if (!qrData) throw new MpError('REJECTED', 'Mercado Pago no devolvió el QR.');
      await this.tenant.db.cobroQr.updateMany({
        where: { id: row.id, status: 'PENDIENTE' },
        data: { orderId: order.id, qrData, checkedAt: new Date() },
      });
    } catch (error) {
      if (!(error instanceof MpError)) throw error;
      this.logger.warn(`Cobro ${row.id}: ${describeMpError(error)}`);
      // Nadie vio el QR: aunque la order se haya creado, no se puede pagar.
      await this.finish(row.id, 'CANCELADO', error.message);
      throw new ConflictException(`${error.message} Probá de nuevo o cobrá de otra forma.`);
    }
    return this.get(session, row.id);
  }

  /** Si la respuesta se pierde, se repite: con la misma referencia no crea otra order. */
  private async createOrder(
    api: MpApi,
    { id, amountCents }: Row,
    posId: string,
    comercioName: string,
  ): Promise<MpOrder> {
    const create = () =>
      api.createOrder({
        reference: id,
        posId,
        amountCents,
        title: `Compra en ${comercioName}`.slice(0, 150),
        expiration: `PT${EXPIRATION_MINUTES}M`,
      });
    try {
      return await create();
    } catch (error) {
      if (error instanceof MpError && error.kind === 'UNAVAILABLE') return create();
      throw error;
    }
  }

  /** Lo consulta la caja mientras muestra el QR: también sirve si el aviso no llega. */
  async get(session: ActiveSession, id: string): Promise<CobroQr> {
    const row = await this.find(session, id);
    if (row.status !== 'PENDIENTE' || !row.orderId) return this.toCobro(session, row);
    // Varias consultas seguidas hacen un solo pedido a Mercado Pago.
    const { count } = await this.tenant.db.cobroQr.updateMany({
      where: { id, checkedAt: { lte: new Date(Date.now() - CHECK_INTERVAL_MS) } },
      data: { checkedAt: new Date() },
    });
    if (count > 0) await this.sync(row);
    return this.toCobro(session, await this.find(session, id));
  }

  /** El último sin terminar de esta caja: la ventana se pudo cerrar con el QR a la vista. */
  async findInProgress(session: ActiveSession): Promise<CobroQr | null> {
    const { caja } = await this.cajas.status(session);
    if (!caja) return null;
    const row = await this.tenant.db.cobroQr.findFirst({
      where: {
        status: 'PENDIENTE',
        orderId: { not: null },
        turno: { cajaId: caja.id, closedAt: null },
      },
      orderBy: { createdAt: 'desc' },
    });
    return row && this.toCobro(session, row);
  }

  async cancel(session: ActiveSession, id: string): Promise<CobroQr> {
    const row = await this.find(session, id);
    if (row.status === 'PENDIENTE') {
      if (!row.orderId) {
        throw new ConflictException('El QR se está generando. Probá de nuevo en un momento.');
      }
      await this.cancelOrder(row, row.orderId);
    }
    return this.toCobro(session, await this.find(session, id));
  }

  private async cancelOrder(row: Row, orderId: string): Promise<void> {
    const api = await this.cuentas.getApi();
    if (!api) throw new ConflictException('Esta caja no tiene Mercado Pago conectado.');
    try {
      await this.apply(row, await api.cancelOrder(orderId));
    } catch (error) {
      if (!(error instanceof MpError)) throw error;
      this.logger.warn(`Cancelar el cobro ${row.id}: ${describeMpError(error)}`);
      // Puede que lo hayan pagado, que ya estuviera cancelado o que la respuesta se perdiera.
      if (await this.sync(row)) return;
      throw new ConflictException(
        error.kind === 'REJECTED'
          ? 'El cliente está pagando y no se puede cancelar. Esperá unos segundos.'
          : `${error.message} Probá de nuevo en un momento.`,
      );
    }
  }

  /** Aviso del webhook. El comercio sale del cobro guardado, no del mensaje. */
  async syncOrder(orderId: string): Promise<void> {
    const comercioIds = await this.jobs.findComercioIds({
      cobrosQr: {
        some: { orderId, OR: [{ status: 'PENDIENTE' }, { refundStatus: 'PENDIENTE' }] },
      },
    });
    for (const comercioId of comercioIds) {
      await this.context.run(comercioId, async () => {
        const row = await this.tenant.db.cobroQr.findFirst({ where: { orderId } });
        if (row?.status === 'PENDIENTE') await this.sync(row);
        // Mercado Pago tarda unos segundos en procesar la devolución, y avisa al terminar.
        else if (row) await this.devoluciones.run(row.id);
      });
    }
  }

  /** Tarea en segundo plano: resuelve los que nadie está mirando. */
  async syncPending(comercioId: string): Promise<void> {
    await this.context.run(comercioId, async () => {
      await this.tenant.db.cobroQr.updateMany({
        where: {
          status: 'PENDIENTE',
          orderId: null,
          createdAt: { lte: new Date(Date.now() - ABANDONED_MS) },
        },
        data: { status: 'CANCELADO', error: 'El QR no se llegó a generar.' },
      });
      const rows = await this.tenant.db.cobroQr.findMany({
        where: {
          status: 'PENDIENTE',
          orderId: { not: null },
          checkedAt: { lte: new Date(Date.now() - CHECK_INTERVAL_MS) },
        },
        orderBy: { checkedAt: 'asc' },
        take: 20,
      });
      for (const row of rows) {
        await this.tenant.db.cobroQr.updateMany({
          where: { id: row.id },
          data: { checkedAt: new Date() },
        });
        await this.sync(row);
      }
    });
  }

  /** Consulta la order y aplica lo que diga. Devuelve si el cobro quedó resuelto. */
  private async sync(row: Row): Promise<boolean> {
    const api = await this.cuentas.getApi();
    if (!api || !row.orderId) return false;
    try {
      return await this.apply(row, await api.getOrder(row.orderId));
    } catch (error) {
      if (!(error instanceof MpError)) throw error;
      this.logger.warn(`Consultar el cobro ${row.id}: ${describeMpError(error)}`);
      return false;
    }
  }

  private async apply(row: Row, order: MpOrder): Promise<boolean> {
    switch (order.status) {
      case 'processed':
        await this.confirm(row, order);
        return true;
      case 'canceled':
        await this.finish(row.id, 'CANCELADO');
        return true;
      case 'expired':
        await this.finish(row.id, 'VENCIDO');
        return true;
      case 'refunded':
        await this.finish(row.id, 'CANCELADO', 'El pago se devolvió desde Mercado Pago.');
        return true;
      default:
        if (order.status !== 'created') {
          this.logger.warn(`Cobro ${row.id}: estado desconocido "${order.status}"`);
        }
        return false;
    }
  }

  private async finish(
    id: string,
    status: 'CANCELADO' | 'VENCIDO',
    error: string | null = null,
  ): Promise<void> {
    await this.tenant.db.cobroQr.updateMany({
      where: { id, status: 'PENDIENTE' },
      data: { status, error },
    });
  }

  /** El cliente pagó: guarda la venta. Si llegan dos confirmaciones juntas, vale la primera. */
  private async confirm(row: Row, order: MpOrder): Promise<void> {
    const { id, comercioId, sucursalId, turnoId, requestId } = row;
    const mismatch = findMismatch(row, order);
    if (mismatch) this.logger.error(`Cobro ${id}: ${mismatch}`);
    await this.tenant.db.$transaction(async (tx) => {
      const isOpen = await this.turnos.tryLock(tx, turnoId);
      const error = mismatch ?? (isOpen ? null : 'El pago llegó con la caja ya cerrada.');
      const { count } = await tx.cobroQr.updateMany({
        where: { id, status: 'PENDIENTE' },
        data: { status: error ? 'PARA_RESOLVER' : 'PAGADO', error },
      });
      if (count === 0 || error) return;
      const sucursal = await tx.sucursal.findUniqueOrThrow({ where: { id: sucursalId } });
      const ventaId = await this.ventas.persist(
        tx,
        { comercioId, sucursalId, currentUserId: row.usuarioId, sucursal, turnoId, requestId },
        PreparedSaleSchema.parse(row.sale),
      );
      await tx.cobroQr.update({ where: { id }, data: { ventaId } });
    }, SALE_TRANSACTION);
    void this.emision.run(comercioId);
  }

  private async find({ sucursalId }: ActiveSession, id: string): Promise<Row> {
    const row = await this.tenant.db.cobroQr.findFirst({ where: { id, sucursalId } });
    if (!row) throw new NotFoundException(NOT_FOUND);
    return row;
  }

  private async toCobro(session: ActiveSession, row: Row): Promise<CobroQr> {
    return {
      id: row.id,
      status: row.status,
      amountCents: row.amountCents,
      qrData: row.qrData,
      secondsLeft: Math.max(0, Math.ceil((row.expiresAt.getTime() - Date.now()) / 1000)),
      isTest: await this.cuentas.isTest(),
      error: row.error,
      venta: row.ventaId ? await this.ventas.get(session, row.ventaId) : null,
    };
  }
}

/** Lo que se pagó tiene que ser exactamente lo que se pidió. */
export function findMismatch(row: Row, order: MpOrder): string | null {
  if (order.external_reference !== row.id) return 'El pago no corresponde a este cobro.';
  try {
    if (toCents(order.total_amount ?? '') === row.amountCents) return null;
  } catch {
    // Un importe que no se entiende tampoco coincide.
  }
  return 'El importe pagado no coincide con el de la venta.';
}
