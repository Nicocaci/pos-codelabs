import { Injectable, Logger } from '@nestjs/common';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';
import { CuentasService } from './cuentas.service';
import { describeMpError, MpError } from './mercado-pago/mp-error';

/** Se puede devolver, pero no en este momento: se reintenta sin molestar a nadie. */
const RETRY_CODES = new Set([
  'refund_in_progress',
  'movement_operations_pending',
  'order_payment_not_yet_enabled_for_refund',
  'idempotency_validation_failed',
]);
const RETRY_MS = 60_000;

const MESSAGES: Record<string, string> = {
  insufficient_money_for_refund: 'No hay dinero suficiente en la cuenta de Mercado Pago.',
  in_store_payment_refund_order: 'Pasó el plazo de Mercado Pago para devolver ese pago.',
  refund_period_exceeded: 'Pasó el plazo de Mercado Pago para devolver ese pago.',
  order_not_found: 'Ese pago no es de la cuenta de Mercado Pago conectada ahora.',
};

/**
 * Devuelve pagos con QR. El pedido queda guardado antes de llamar a Mercado Pago, así que
 * una respuesta perdida o un corte no lo pierden: `runPending` lo retoma.
 */
@Injectable()
export class DevolucionesService {
  private readonly logger = new Logger(DevolucionesService.name);

  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly cuentas: CuentasService,
  ) {}

  /** Dentro de la anulación. Devuelve el cobro a devolver, o null si no se pagó con QR confirmado. */
  async requestForVenta(tx: TenantTx, ventaId: string, usuarioId: string): Promise<string | null> {
    const cobro = await tx.cobroQr.findFirst({ where: { ventaId, status: 'PAGADO' } });
    if (!cobro) return null;
    await tx.cobroQr.update({
      where: { id: cobro.id },
      data: { refundStatus: 'PENDIENTE', refundError: null, resolvedById: usuarioId },
    });
    return cobro.id;
  }

  /** Intenta una devolución pedida. Nunca falla: deja escrito cómo quedó. */
  async run(id: string): Promise<void> {
    const row = await this.tenant.db.cobroQr.findFirst({
      where: { id, refundStatus: 'PENDIENTE' },
    });
    if (!row?.orderId) return;
    await this.tenant.db.cobroQr.updateMany({
      where: { id },
      data: { refundTriedAt: new Date() },
    });
    const api = await this.cuentas.getApi();
    if (!api) return this.finish(id, 'La cuenta de Mercado Pago no está conectada.');
    try {
      // Primero se mira: un intento anterior pudo salir, o la devolvieron desde la app.
      const { status } = await api.getOrder(row.orderId);
      const result = status === 'refunded' ? status : await api.refundOrder(row.orderId);
      if (result === 'refunded') await this.finish(id, null);
    } catch (error) {
      if (!(error instanceof MpError)) throw error;
      this.logger.warn(`Devolver el cobro ${id}: ${describeMpError(error)}`);
      const code = error.detail.code ?? '';
      if (code === 'order_already_refunded') return this.finish(id, null);
      if (error.kind === 'UNAVAILABLE' || RETRY_CODES.has(code)) return;
      await this.finish(id, MESSAGES[code] ?? error.message);
    }
  }

  private async finish(id: string, error: string | null): Promise<void> {
    await this.tenant.db.cobroQr.updateMany({
      where: { id, refundStatus: 'PENDIENTE' },
      data: error
        ? { refundStatus: 'FALLIDA', refundError: error }
        : { refundStatus: 'HECHA', refundError: null, resolvedAt: new Date() },
    });
  }

  async runPending(): Promise<void> {
    const rows = await this.tenant.db.cobroQr.findMany({
      where: {
        refundStatus: 'PENDIENTE',
        OR: [{ refundTriedAt: null }, { refundTriedAt: { lte: new Date(Date.now() - RETRY_MS) } }],
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });
    for (const { id } of rows) await this.run(id);
  }
}
