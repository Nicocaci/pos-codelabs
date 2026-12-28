import { ConflictException, Injectable } from '@nestjs/common';
import {
  ArqueoSchema,
  MedioPagoSchema,
  sumCents,
  type Arqueo,
  type CashMovementType,
  type CloseTurno,
  type CreateArqueo,
  type PosStatus,
  type TurnoSummary,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { onUniqueConflict } from '../common/prisma-errors';
import { Prisma } from '../generated/prisma/client';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';
import { CajasService } from './cajas.service';
import { listMovements } from './cash-movements';

const NO_TURNO = 'La caja está cerrada. Abrila para seguir.';

type ArqueoRow = Prisma.ArqueoGetPayload<{ include: { usuario: true } }>;

const isBlind = ({ currentUser }: ActiveSession) => currentUser.role === 'CAJERO';

function toArqueo(row: ArqueoRow, hidesCash: boolean): Arqueo {
  return {
    id: row.id,
    type: row.type,
    createdAt: row.createdAt.toISOString(),
    userName: row.usuario.name,
    countedCashCents: Number(row.countedCashCents),
    bills: ArqueoSchema.shape.bills.parse(row.bills),
    expectedCashCents: hidesCash ? null : Number(row.expectedCashCents),
  };
}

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
    return this.summarize(this.tenant.db, session, turno.id);
  }

  /** Conteo a mitad del turno: no lo cierra. */
  async count(session: ActiveSession, input: CreateArqueo): Promise<Arqueo> {
    await this.checkCurrent(session, input.turnoId);
    return this.tenant.db.$transaction(async (tx) => {
      await this.lock(tx, input.turnoId);
      const expectedCashCents = await this.expectedCash(tx, input.turnoId);
      const row = await this.saveArqueo(tx, session, 'PARCIAL', input, expectedCashCents);
      return toArqueo(row, isBlind(session));
    });
  }

  async close(session: ActiveSession, input: CloseTurno): Promise<TurnoSummary> {
    const { turnoId, countedCashCents, note } = input;
    await this.checkCurrent(session, turnoId);
    return this.tenant.db.$transaction(async (tx) => {
      await this.lock(tx, turnoId);
      await this.checkCobrosQr(tx, session, turnoId);
      const expectedCashCents = await this.expectedCash(tx, turnoId);
      await this.saveArqueo(tx, session, 'CIERRE', input, expectedCashCents);
      await tx.turnoCaja.update({
        where: { id: turnoId },
        data: {
          closedAt: new Date(),
          closedById: session.currentUserId,
          expectedCashCents,
          countedCashCents,
          closingNote: note || null,
        },
      });
      return this.summarize(tx, session, turnoId);
    });
  }

  /**
   * Un QR sin terminar se puede pagar en cualquier momento, y su venta va en este turno. Si
   * ya venció y Mercado Pago no contesta, un encargado puede cerrar igual.
   */
  private async checkCobrosQr(
    tx: TenantTx,
    session: ActiveSession,
    turnoId: string,
  ): Promise<void> {
    const pending = await tx.cobroQr.findMany({ where: { turnoId, status: 'PENDIENTE' } });
    if (pending.length === 0) return;
    if (pending.some(({ expiresAt }) => expiresAt > new Date())) {
      throw new ConflictException(
        'Hay un cobro con QR sin terminar. Cancelalo o esperá unos minutos a que venza.',
      );
    }
    if (session.currentUser.role === 'CAJERO') {
      throw new ConflictException(
        'Falta confirmar un cobro con QR. Esperá un momento o pedile a un encargado que cierre.',
      );
    }
  }

  /** La pantalla puede haber quedado con un turno que otra terminal ya cerró. */
  private async checkCurrent(session: ActiveSession, turnoId: string): Promise<void> {
    if ((await this.findOpen(session)).id !== turnoId) throw new ConflictException(NO_TURNO);
  }

  private saveArqueo(
    tx: TenantTx,
    session: ActiveSession,
    type: 'PARCIAL' | 'CIERRE',
    { turnoId, countedCashCents, bills }: CreateArqueo,
    expectedCashCents: number,
  ): Promise<ArqueoRow> {
    return tx.arqueo.create({
      data: {
        comercioId: session.comercioId,
        turnoId,
        usuarioId: session.currentUserId,
        type,
        countedCashCents,
        expectedCashCents,
        ...(bills ? { bills } : {}),
      },
      include: { usuario: true },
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
    if (!(await this.tryLock(tx, turnoId))) throw new ConflictException(NO_TURNO);
  }

  /** Como `lock`, pero devuelve false si el turno ya está cerrado. */
  async tryLock(tx: TenantTx, turnoId: string): Promise<boolean> {
    const rows = await this.tenant.rawSql<{ id: string }>(
      tx,
      (comercioId) => Prisma.sql`
        SELECT id FROM turnos_caja
        WHERE comercio_id = ${comercioId}::uuid AND id = ${turnoId}::uuid AND closed_at IS NULL
        FOR UPDATE`,
    );
    return rows.length > 0;
  }

  /** Efectivo que debería haber en el cajón: el inicial más todos los movimientos. */
  async expectedCash(
    db: Pick<TenantTx, 'turnoCaja' | 'movimientoCaja'>,
    turnoId: string,
  ): Promise<number> {
    const turno = await db.turnoCaja.findUniqueOrThrow({ where: { id: turnoId } });
    const { _sum } = await db.movimientoCaja.aggregate({
      where: { turnoId, method: 'EFECTIVO' },
      _sum: { amountCents: true },
    });
    return Number(turno.initialCashCents + (_sum.amountCents ?? 0n));
  }

  async summarize(
    db: Pick<TenantTx, 'turnoCaja' | 'movimientoCaja' | 'venta' | 'arqueo'>,
    session: ActiveSession,
    turnoId: string,
  ): Promise<TurnoSummary> {
    const turno = await db.turnoCaja.findUniqueOrThrow({
      where: { id: turnoId },
      include: { caja: true, sucursal: true, openedBy: true, closedBy: true },
    });
    const sums = await db.movimientoCaja.groupBy({
      by: ['method'],
      where: { turnoId, ventaId: { not: null } },
      _sum: { amountCents: true },
    });
    const salesCount = await db.venta.count({ where: { turnoId, status: 'CONFIRMADA' } });
    const voidedCount = await db.venta.count({ where: { turnoId, status: 'ANULADA' } });
    const arqueos = await db.arqueo.findMany({
      where: { turnoId },
      include: { usuario: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const movements = await listMovements(db, turnoId);
    const total = (type: CashMovementType) =>
      sumCents(movements.filter((m) => m.type === type && !m.voided).map((m) => m.amountCents));
    const amounts = new Map(sums.map(({ method, _sum }) => [method, Number(_sum.amountCents)]));
    // El cajero cuenta sin saber cuánto debería haber, para no acomodar el número.
    const hidesCash = turno.closedAt === null && isBlind(session);
    return {
      id: turno.id,
      comercioName: session.comercio.name,
      sucursalName: turno.sucursal.name,
      cajaName: turno.caja.name,
      openedAt: turno.openedAt.toISOString(),
      openedByName: turno.openedBy.name,
      closedAt: turno.closedAt?.toISOString() ?? null,
      closedByName: turno.closedBy?.name ?? null,
      initialCashCents: Number(turno.initialCashCents),
      expectedCashCents: hidesCash ? null : await this.expectedCash(db, turnoId),
      countedCashCents: turno.countedCashCents === null ? null : Number(turno.countedCashCents),
      closingNote: turno.closingNote,
      salesCount,
      voidedCount,
      totals: MedioPagoSchema.options.flatMap((method) => {
        const amountCents = amounts.get(method);
        const isHidden = hidesCash && method === 'EFECTIVO';
        return amountCents === undefined || isHidden ? [] : [{ method, amountCents }];
      }),
      incomeCents: total('INGRESO'),
      withdrawalCents: total('RETIRO'),
      movements,
      arqueos: arqueos.map((row) => toArqueo(row, hidesCash)),
    };
  }
}
