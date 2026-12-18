import { ConflictException, Injectable } from '@nestjs/common';
import { MedioPagoSchema, type PosStatus, type TurnoSummary } from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { onUniqueConflict } from '../common/prisma-errors';
import { Prisma } from '../generated/prisma/client';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';
import { CajasService } from './cajas.service';

const NO_TURNO = 'La caja está cerrada. Abrila para seguir.';

@Injectable()
export class TurnosService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly cajas: CajasService,
  ) {}

  async open(session: ActiveSession, initialCashCents: number): Promise<PosStatus> {
    const caja = await this.cajas.current(session);
    const { comercioId, sucursalId, currentUserId: openedById } = session;
    await onUniqueConflict('La caja ya está abierta.', () =>
      this.tenant.db.$transaction(async (tx) => {
        const active = await this.tenant.rawSql<{ id: string }>(
          tx,
          (tenantId) => Prisma.sql`
            SELECT id FROM cajas
            WHERE comercio_id = ${tenantId}::uuid AND id = ${caja.id}::uuid AND is_active
            FOR UPDATE`,
        );
        if (active.length === 0) throw new ConflictException('Esa caja está desactivada.');
        await tx.turnoCaja.create({
          data: { comercioId, sucursalId, cajaId: caja.id, openedById, initialCashCents },
        });
      }),
    );
    return this.cajas.status(session);
  }

  async summary(session: ActiveSession): Promise<TurnoSummary> {
    const turno = await this.findOpen(session);
    return this.summarize(this.tenant.db, turno.id);
  }

  async close(
    session: ActiveSession,
    turnoId: string,
    countedCashCents: number,
  ): Promise<TurnoSummary> {
    const turno = await this.findOpen(session);
    // La pantalla puede haber quedado con un turno que otra terminal ya cerró.
    if (turno.id !== turnoId) throw new ConflictException(NO_TURNO);
    return this.tenant.db.$transaction(async (tx) => {
      await this.lock(tx, turnoId);
      const { expectedCashCents } = await this.summarize(tx, turnoId);
      await tx.turnoCaja.update({
        where: { id: turnoId },
        data: {
          closedAt: new Date(),
          closedById: session.currentUserId,
          expectedCashCents,
          countedCashCents,
        },
      });
      return this.summarize(tx, turnoId);
    });
  }

  async findOpen(session: ActiveSession): Promise<{ id: string }> {
    const caja = await this.cajas.current(session);
    const turno = await this.tenant.db.turnoCaja.findFirst({
      where: { cajaId: caja.id, closedAt: null },
      select: { id: true },
    });
    if (!turno) throw new ConflictException(NO_TURNO);
    return turno;
  }

  /**
   * Bloquea el turno hasta el final de la transacción: mientras se guarda o anula una venta
   * no se puede cerrar, y al revés. Falla si ya está cerrado.
   */
  async lock(tx: TenantTx, turnoId: string): Promise<void> {
    const rows = await this.tenant.rawSql<{ id: string }>(
      tx,
      (comercioId) => Prisma.sql`
        SELECT id FROM turnos_caja
        WHERE comercio_id = ${comercioId}::uuid AND id = ${turnoId}::uuid AND closed_at IS NULL
        FOR UPDATE`,
    );
    if (rows.length === 0) throw new ConflictException(NO_TURNO);
  }

  private async summarize(
    db: Pick<TenantTx, 'turnoCaja' | 'movimientoCaja' | 'venta'>,
    turnoId: string,
  ): Promise<TurnoSummary> {
    const turno = await db.turnoCaja.findUniqueOrThrow({
      where: { id: turnoId },
      include: { caja: true, openedBy: true, closedBy: true },
    });
    const sums = await db.movimientoCaja.groupBy({
      by: ['method'],
      where: { turnoId },
      _sum: { amountCents: true },
    });
    const salesCount = await db.venta.count({ where: { turnoId, status: 'CONFIRMADA' } });
    const voidedCount = await db.venta.count({ where: { turnoId, status: 'ANULADA' } });
    const amounts = new Map(sums.map(({ method, _sum }) => [method, Number(_sum.amountCents)]));
    const initialCashCents = Number(turno.initialCashCents);
    return {
      id: turno.id,
      cajaName: turno.caja.name,
      openedAt: turno.openedAt.toISOString(),
      openedByName: turno.openedBy.name,
      closedAt: turno.closedAt?.toISOString() ?? null,
      closedByName: turno.closedBy?.name ?? null,
      initialCashCents,
      expectedCashCents: initialCashCents + (amounts.get('EFECTIVO') ?? 0),
      countedCashCents: turno.countedCashCents === null ? null : Number(turno.countedCashCents),
      salesCount,
      voidedCount,
      totals: MedioPagoSchema.options.flatMap((method) => {
        const amountCents = amounts.get(method);
        return amountCents === undefined ? [] : [{ method, amountCents }];
      }),
    };
  }
}
