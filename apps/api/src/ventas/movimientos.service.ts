import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { formatARS, type CashMovement, type CreateCashMovement } from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';
import { listMovements, manual, movementInclude as include, toMovement } from './cash-movements';
import { TurnosService } from './turnos.service';

@Injectable()
export class MovimientosService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly turnos: TurnosService,
  ) {}

  async list(session: ActiveSession): Promise<CashMovement[]> {
    const turno = await this.turnos.findOpen(session);
    return listMovements(this.tenant.db, turno.id);
  }

  /** Con un `requestId` repetido devuelve el movimiento ya guardado. */
  async create(session: ActiveSession, input: CreateCashMovement): Promise<CashMovement> {
    const { requestId, type, amountCents, reason } = input;
    // Se controla el rol de quien atiende: el encargado puede retirar con su PIN en la caja.
    if (type === 'RETIRO' && session.currentUser.role === 'CAJERO') {
      throw new ForbiddenException('Solo un encargado o el dueño puede retirar efectivo.');
    }
    const findSaved = (db: Pick<TenantTx, 'movimientoCaja'>) =>
      db.movimientoCaja.findFirst({ where: { requestId, ...manual }, include });
    const saved = await findSaved(this.tenant.db);
    if (saved) return toMovement(saved);

    const turno = await this.turnos.findOpen(session);
    return this.tenant.db.$transaction(async (tx) => {
      await this.turnos.lock(tx, turno.id);
      // Dos pedidos iguales a la vez: el segundo espera el bloqueo y encuentra el primero.
      const repeated = await findSaved(tx);
      if (repeated) return toMovement(repeated);
      if (type === 'RETIRO') await this.checkCash(tx, turno.id, amountCents);
      const row = await tx.movimientoCaja.create({
        data: {
          comercioId: session.comercioId,
          turnoId: turno.id,
          usuarioId: session.currentUserId,
          type,
          method: 'EFECTIVO',
          amountCents: type === 'RETIRO' ? -amountCents : amountCents,
          reason,
          requestId,
        },
        include,
      });
      return toMovement(row);
    });
  }

  async void(session: ActiveSession, id: string, reason: string): Promise<CashMovement> {
    if (session.currentUser.role === 'CAJERO') {
      throw new ForbiddenException('Solo un encargado o el dueño puede anular un movimiento.');
    }
    const turno = await this.turnos.findOpen(session);
    return this.tenant.db.$transaction(async (tx) => {
      await this.turnos.lock(tx, turno.id);
      const where = { id, turnoId: turno.id, ...manual };
      const found = await tx.movimientoCaja.findFirst({ where, include });
      if (!found) throw new NotFoundException('No encontramos ese movimiento en este turno.');
      if (found.voidedBy) throw new ConflictException('Ese movimiento ya está anulado.');
      const amountCents = -Number(found.amountCents);
      // Anular un ingreso saca efectivo, igual que un retiro.
      if (amountCents < 0) await this.checkCash(tx, turno.id, -amountCents);
      await tx.movimientoCaja.create({
        data: {
          comercioId: session.comercioId,
          turnoId: turno.id,
          usuarioId: session.currentUserId,
          type: 'ANULACION',
          method: 'EFECTIVO',
          amountCents,
          reason,
          voidsId: id,
        },
      });
      return toMovement(await tx.movimientoCaja.findFirstOrThrow({ where, include }));
    });
  }

  private async checkCash(tx: TenantTx, turnoId: string, amountCents: number): Promise<void> {
    const available = await this.turnos.expectedCash(tx, turnoId);
    if (amountCents > available) {
      throw new ConflictException(
        `En la caja debería haber ${formatARS(available)}. Si hay más, registrá primero el ingreso.`,
      );
    }
  }
}
