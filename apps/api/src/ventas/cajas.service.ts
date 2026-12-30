import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Caja, CreateCaja, PosStatus, UpdateCaja } from '@codelabs-pos/shared';
import { SessionsService, type ActiveSession } from '../auth/sessions.service';
import { onUniqueConflict } from '../common/prisma-errors';
import { ComprobantesService } from '../facturacion/comprobantes.service';
import type { Prisma } from '../generated/prisma/client';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';

const DUPLICATED_NAME = 'Esa sucursal ya tiene una caja con ese nombre.';

const include = {
  sucursal: { select: { id: true, name: true } },
  turnos: {
    where: { closedAt: null },
    select: { openedAt: true, openedBy: { select: { name: true } } },
  },
} satisfies Prisma.CajaInclude;

function toCaja(row: Prisma.CajaGetPayload<{ include: typeof include }>): Caja {
  const { id, name, isActive, sucursal, turnos } = row;
  const [turno] = turnos;
  return {
    id,
    name,
    isActive,
    sucursal,
    isOpen: turno !== undefined,
    openTurno: turno
      ? { openedAt: turno.openedAt.toISOString(), openedByName: turno.openedBy.name }
      : null,
  };
}

/** Tope de descuento de quien atiende, en porcentaje. null: sin tope. */
export function maxDiscountPercent({ currentUser, comercio }: ActiveSession): number | null {
  return currentUser.role === 'CAJERO' ? comercio.cashierDiscountRate / 100 : null;
}

@Injectable()
export class CajasService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly sessions: SessionsService,
    private readonly comprobantes: ComprobantesService,
  ) {}

  /** Un encargado con sucursal asignada no ve quién atiende en las otras. */
  async list({ currentUser }: ActiveSession): Promise<Caja[]> {
    const rows = await this.tenant.db.caja.findMany({
      include,
      orderBy: [{ sucursal: { name: 'asc' } }, { name: 'asc' }],
    });
    const own = currentUser.sucursalId;
    return rows
      .map(toCaja)
      .map((caja) => (own && caja.sucursal.id !== own ? { ...caja, openTurno: null } : caja));
  }

  async create({ comercioId }: ActiveSession, input: CreateCaja): Promise<Caja> {
    const sucursal = await this.tenant.db.sucursal.findFirst({
      where: { id: input.sucursalId, isActive: true },
    });
    if (!sucursal) throw new NotFoundException('No encontramos esa sucursal.');
    return onUniqueConflict(DUPLICATED_NAME, async () =>
      toCaja(await this.tenant.db.caja.create({ data: { ...input, comercioId }, include })),
    );
  }

  async update(id: string, input: UpdateCaja): Promise<Caja> {
    return onUniqueConflict(DUPLICATED_NAME, () =>
      this.tenant.db.$transaction(async (tx) => {
        const current = await tx.caja.findUnique({ where: { id } });
        if (!current) throw new NotFoundException('No encontramos esa caja.');
        // Primero se escribe: bloquea la caja, y abrir un turno espera a que esto termine.
        const caja = await tx.caja.update({ where: { id }, data: input, include });
        if (input.isActive === false) {
          if (caja.turnos.length > 0) {
            throw new BadRequestException('La caja está abierta. Cerrala primero.');
          }
          const { sucursalId } = caja;
          if ((await tx.caja.count({ where: { sucursalId, isActive: true } })) === 0) {
            throw new BadRequestException('La sucursal tiene que tener al menos una caja activa.');
          }
        }
        return toCaja(caja);
      }),
    );
  }

  async choose(session: ActiveSession, cajaId: string): Promise<PosStatus> {
    const caja = await this.tenant.db.caja.findFirst({
      where: { id: cajaId, sucursalId: session.sucursalId, isActive: true },
    });
    if (!caja) throw new NotFoundException('No encontramos esa caja en esta sucursal.');
    return this.status(await this.sessions.update(session.id, { cajaId }));
  }

  async status(session: ActiveSession): Promise<PosStatus> {
    const rows = await this.tenant.db.caja.findMany({
      where: { sucursalId: session.sucursalId, isActive: true },
      orderBy: { name: 'asc' },
    });
    const cajas = rows.map(({ id, name }) => ({ id, name }));
    const caja = this.pick(session, cajas);
    const mpPosId = rows.find(({ id }) => id === caja?.id)?.mpPosId;
    const turno =
      caja &&
      (await this.tenant.db.turnoCaja.findFirst({
        where: { cajaId: caja.id, closedAt: null },
        include: { openedBy: true },
      }));
    return {
      caja,
      cajas,
      turno: turno && {
        id: turno.id,
        openedAt: turno.openedAt.toISOString(),
        openedByName: turno.openedBy.name,
      },
      ticketWidthMm: session.comercio.ticketWidthMm,
      maxDiscountPercent: maxDiscountPercent(session),
      isInvoicing: await this.comprobantes.isInvoicing(session),
      isQrAutomatic:
        Boolean(mpPosId) &&
        (await this.tenant.db.cuentaMercadoPago.count({ where: { accessToken: { not: null } } })) >
          0,
    };
  }

  /** Caja de esta terminal, o un error si todavía hay que elegirla. */
  async current(session: ActiveSession): Promise<{ id: string; name: string }> {
    const { caja } = await this.status(session);
    if (!caja) throw new ConflictException('Elegí primero en qué caja estás.');
    return caja;
  }

  /** La elegida en la terminal. Si la sucursal tiene una sola, no hace falta elegir. */
  private pick<T extends { id: string }>({ cajaId }: ActiveSession, cajas: T[]): T | null {
    return (
      cajas.find(({ id }) => id === cajaId) ?? (cajas.length === 1 ? (cajas[0] ?? null) : null)
    );
  }
}
