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

const comercioSelect = { id: true, name: true };
const sucursalSelect = { id: true, name: true, address: true, isActive: true };
const DUPLICATED_NAME = 'Ya tenés una sucursal con ese nombre.';

@Injectable()
export class ComerciosService {
  constructor(private readonly tenant: TenantPrismaService) {}

  getComercio({ comercioId }: ActiveSession): Promise<Comercio> {
    return this.tenant.db.comercio.findUniqueOrThrow({
      where: { id: comercioId },
      select: comercioSelect,
    });
  }

  updateComercio({ comercioId }: ActiveSession, data: UpdateComercio): Promise<Comercio> {
    return this.tenant.db.comercio.update({
      where: { id: comercioId },
      data,
      select: comercioSelect,
    });
  }

  listSucursales(): Promise<Sucursal[]> {
    return this.tenant.db.sucursal.findMany({ select: sucursalSelect, orderBy: { name: 'asc' } });
  }

  createSucursal({ comercioId }: ActiveSession, data: CreateSucursal): Promise<Sucursal> {
    return onUniqueConflict(DUPLICATED_NAME, () =>
      this.tenant.db.sucursal.create({ data: { ...data, comercioId }, select: sucursalSelect }),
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
    return onUniqueConflict(DUPLICATED_NAME, () =>
      this.tenant.db.sucursal.update({ where: { id }, data, select: sucursalSelect }),
    );
  }
}
