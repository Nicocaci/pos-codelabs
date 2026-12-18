import { Injectable, NotFoundException } from '@nestjs/common';
import {
  normalizeText,
  type CreateProveedor,
  type CreateRubro,
  type Proveedor,
  type Rubro,
  type UpdateProveedor,
  type UpdateRubro,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { onUniqueConflict } from '../common/prisma-errors';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';

const rubroSelect = { id: true, name: true, isActive: true };
const proveedorSelect = { ...rubroSelect, phone: true, notes: true };
const DUPLICATED_RUBRO = 'Ya tenés un rubro con ese nombre.';
const DUPLICATED_PROVEEDOR = 'Ya tenés un proveedor con ese nombre.';

const withSearchName = (name: string | undefined) =>
  name === undefined ? {} : { searchName: normalizeText(name) };

/** Rubros y proveedores: las dos formas de agrupar productos. */
@Injectable()
export class ClasificacionService {
  constructor(private readonly tenant: TenantPrismaService) {}

  listRubros(): Promise<Rubro[]> {
    return this.tenant.db.rubro.findMany({ select: rubroSelect, orderBy: { searchName: 'asc' } });
  }

  createRubro({ comercioId }: ActiveSession, input: CreateRubro): Promise<Rubro> {
    const data = { ...input, searchName: normalizeText(input.name), comercioId };
    return onUniqueConflict(DUPLICATED_RUBRO, () =>
      this.tenant.db.rubro.create({ data, select: rubroSelect }),
    );
  }

  async updateRubro(id: string, input: UpdateRubro): Promise<Rubro> {
    const rubro = await this.tenant.db.rubro.findUnique({ where: { id } });
    if (!rubro) throw new NotFoundException('No encontramos ese rubro.');
    const data = { ...input, ...withSearchName(input.name) };
    return onUniqueConflict(DUPLICATED_RUBRO, () =>
      this.tenant.db.rubro.update({ where: { id }, data, select: rubroSelect }),
    );
  }

  listProveedores(): Promise<Proveedor[]> {
    return this.tenant.db.proveedor.findMany({
      select: proveedorSelect,
      orderBy: { searchName: 'asc' },
    });
  }

  createProveedor({ comercioId }: ActiveSession, input: CreateProveedor): Promise<Proveedor> {
    const data = { ...input, searchName: normalizeText(input.name), comercioId };
    return onUniqueConflict(DUPLICATED_PROVEEDOR, () =>
      this.tenant.db.proveedor.create({ data, select: proveedorSelect }),
    );
  }

  async updateProveedor(id: string, input: UpdateProveedor): Promise<Proveedor> {
    const proveedor = await this.tenant.db.proveedor.findUnique({ where: { id } });
    if (!proveedor) throw new NotFoundException('No encontramos ese proveedor.');
    const data = { ...input, ...withSearchName(input.name) };
    return onUniqueConflict(DUPLICATED_PROVEEDOR, () =>
      this.tenant.db.proveedor.update({ where: { id }, data, select: proveedorSelect }),
    );
  }
}
