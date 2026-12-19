import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  Comercio,
  CreateSucursal,
  Sucursal,
  UpdateComercio,
  UpdateSucursal,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { onUniqueConflict } from '../common/prisma-errors';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { FIRST_CAJA_NAME } from './create-comercio';

const comercioSelect = {
  id: true,
  name: true,
  ticketWidthMm: true,
  cashierDiscountRate: true,
} as const;
const sucursalSelect = { id: true, name: true, address: true, salesPoint: true, isActive: true };
type ComercioRow = { id: string; name: string; ticketWidthMm: number; cashierDiscountRate: number };

function toComercio({ cashierDiscountRate, ticketWidthMm, ...row }: ComercioRow): Comercio {
  return {
    ...row,
    ticketWidthMm: ticketWidthMm === 58 ? 58 : 80,
    cashierDiscountPercent: cashierDiscountRate / 100,
  };
}

const DUPLICATED = 'Ya tenés una sucursal con ese nombre o ese punto de venta.';

@Injectable()
export class ComerciosService {
  constructor(private readonly tenant: TenantPrismaService) {}

  async getComercio({ comercioId }: ActiveSession): Promise<Comercio> {
    const row = await this.tenant.db.comercio.findUniqueOrThrow({
      where: { id: comercioId },
      select: comercioSelect,
    });
    return toComercio(row);
  }

  async updateComercio(
    { comercioId }: ActiveSession,
    { cashierDiscountPercent, ...data }: UpdateComercio,
  ): Promise<Comercio> {
    const row = await this.tenant.db.comercio.update({
      where: { id: comercioId },
      data: {
        ...data,
        ...(cashierDiscountPercent === undefined
          ? {}
          : { cashierDiscountRate: Math.round(cashierDiscountPercent * 100) }),
      },
      select: comercioSelect,
    });
    return toComercio(row);
  }

  listSucursales(): Promise<Sucursal[]> {
    return this.tenant.db.sucursal.findMany({ select: sucursalSelect, orderBy: { name: 'asc' } });
  }

  createSucursal({ comercioId }: ActiveSession, data: CreateSucursal): Promise<Sucursal> {
    return onUniqueConflict(DUPLICATED, () =>
      this.tenant.db.$transaction(async (tx) => {
        const sucursal = await tx.sucursal.create({
          data: { ...data, comercioId },
          select: sucursalSelect,
        });
        await tx.caja.create({
          data: { comercioId, sucursalId: sucursal.id, name: FIRST_CAJA_NAME },
        });
        return sucursal;
      }),
    );
  }

  async updateSucursal(
    session: ActiveSession,
    id: string,
    data: UpdateSucursal,
  ): Promise<Sucursal> {
    const sucursal = await this.tenant.db.sucursal.findUnique({ where: { id } });
    if (!sucursal) throw new NotFoundException('No encontramos esa sucursal.');
    // Desactivarla cerraría esta misma sesión. También garantiza que siempre quede una activa.
    if (data.isActive === false && id === session.sucursalId) {
      throw new BadRequestException('Es la sucursal en la que estás. Cambiá a otra primero.');
    }
    if (
      data.isActive === false &&
      (await this.tenant.db.turnoCaja.findFirst({ where: { sucursalId: id, closedAt: null } }))
    ) {
      throw new BadRequestException('Esa sucursal tiene una caja abierta. Cerrala primero.');
    }
    return onUniqueConflict(DUPLICATED, () =>
      this.tenant.db.sucursal.update({ where: { id }, data, select: sucursalSelect }),
    );
  }
}
