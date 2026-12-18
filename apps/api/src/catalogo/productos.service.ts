import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  normalizeText,
  type CambioPrecio,
  type CreateProducto,
  type PosProducto,
  type Producto,
  type ProductoPage,
  type ProductoQuery,
  type UpdateProducto,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import type { Prisma } from '../generated/prisma/client';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';
import { CatalogWriter } from './catalog-writer';

const PAGE_SIZE = 50;
const POS_RESULTS = 20;

/** Incluye solo el stock de la sucursal de la terminal. */
function includeFor({ sucursalId }: ActiveSession) {
  return {
    rubro: { select: { id: true, name: true } },
    proveedor: { select: { id: true, name: true } },
    codigos: { orderBy: { code: 'asc' } },
    stocks: { where: { sucursalId } },
  } satisfies Prisma.ProductoInclude;
}

type ProductoRow = Prisma.ProductoGetPayload<{ include: ReturnType<typeof includeFor> }>;

function toPosProducto(row: ProductoRow): PosProducto {
  return {
    id: row.id,
    name: row.name,
    priceCents: row.priceCents,
    codes: row.codigos.map(({ code }) => code),
    stock: row.stocks[0]?.quantity.toFixed() ?? '0',
  };
}

function toProducto(row: ProductoRow): Producto {
  return {
    ...toPosProducto(row),
    rubro: row.rubro,
    proveedor: row.proveedor,
    costCents: row.costCents,
    ivaRate: row.ivaRate,
    isActive: row.isActive,
  };
}

/** Prisma no escapa los comodines de LIKE: sin esto, buscar "%" trae todo. */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

/** Cada palabra tiene que aparecer en el nombre, o el texto ser el comienzo de un código. */
function searchWhere(q: string): Prisma.ProductoWhereInput {
  if (!q) return {};
  const words = normalizeText(q).split(' ');
  return {
    OR: [
      { AND: words.map((word) => ({ searchName: { contains: escapeLike(word) } })) },
      { codigos: { some: { code: { startsWith: escapeLike(q) } } } },
    ],
  };
}

@Injectable()
export class ProductosService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly writer: CatalogWriter,
  ) {}

  async list(session: ActiveSession, query: ProductoQuery): Promise<ProductoPage> {
    const where: Prisma.ProductoWhereInput = {
      ...searchWhere(query.q),
      isActive: query.estado === 'activos',
      ...(query.rubroId ? { rubroId: query.rubroId } : {}),
      ...(query.proveedorId ? { proveedorId: query.proveedorId } : {}),
    };
    const [rows, total] = await Promise.all([
      this.tenant.db.producto.findMany({
        where,
        include: includeFor(session),
        orderBy: [{ searchName: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.tenant.db.producto.count({ where }),
    ]);
    return { items: rows.map(toProducto), total, pageSize: PAGE_SIZE };
  }

  async searchForPos(session: ActiveSession, q: string): Promise<PosProducto[]> {
    const rows = await this.tenant.db.producto.findMany({
      where: { ...searchWhere(q), isActive: true },
      include: includeFor(session),
      orderBy: [{ searchName: 'asc' }, { id: 'asc' }],
      take: POS_RESULTS,
    });
    return rows.map(toPosProducto);
  }

  async findByCode(session: ActiveSession, code: string): Promise<PosProducto> {
    const row = await this.tenant.db.producto.findFirst({
      where: { isActive: true, codigos: { some: { code } } },
      include: includeFor(session),
    });
    if (!row) throw new NotFoundException('No hay un producto con ese código.');
    return toPosProducto(row);
  }

  /** Datos vigentes de un carrito. Los que faltan en la respuesta ya no se venden. */
  async findByIds(session: ActiveSession, ids: string[]): Promise<PosProducto[]> {
    const rows = await this.tenant.db.producto.findMany({
      where: { id: { in: ids }, isActive: true },
      include: includeFor(session),
    });
    return rows.map(toPosProducto);
  }

  async get(session: ActiveSession, id: string): Promise<Producto> {
    const row = await this.tenant.db.producto.findUnique({
      where: { id },
      include: includeFor(session),
    });
    if (!row) throw new NotFoundException('No encontramos ese producto.');
    return toProducto(row);
  }

  async create(session: ActiveSession, { codes, ...input }: CreateProducto): Promise<Producto> {
    const { comercioId } = session;
    const id = await this.writer.write(session, async (tx) => {
      await this.checkReferences(tx, input);
      await this.checkCodes(tx, codes);
      const producto = await tx.producto.create({
        data: { ...input, searchName: normalizeText(input.name), comercioId },
      });
      await tx.codigoBarra.createMany({
        data: codes.map((code) => ({ comercioId, productoId: producto.id, code })),
      });
      return producto.id;
    });
    return this.get(session, id);
  }

  async update(
    session: ActiveSession,
    id: string,
    { codes, ...input }: UpdateProducto,
  ): Promise<Producto> {
    const { comercioId } = session;
    await this.writer.write(session, async (tx) => {
      const current = await tx.producto.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('No encontramos ese producto.');
      // Lo que no cambia no se revisa: puede tener un rubro que después se desactivó.
      await this.checkReferences(tx, {
        rubroId: input.rubroId === current.rubroId ? null : input.rubroId,
        proveedorId: input.proveedorId === current.proveedorId ? null : input.proveedorId,
      });
      const updated = await tx.producto.update({
        where: { id },
        data: {
          ...input,
          ...(input.name === undefined ? {} : { searchName: normalizeText(input.name) }),
        },
      });
      await this.writer.recordPrices(tx, session, 'MANUAL', [
        { productoId: id, oldPriceCents: current.priceCents, newPriceCents: updated.priceCents },
      ]);
      if (codes) {
        await this.checkCodes(tx, codes, id);
        await tx.codigoBarra.deleteMany({ where: { productoId: id, code: { notIn: codes } } });
        await tx.codigoBarra.createMany({
          data: codes.map((code) => ({ comercioId, productoId: id, code })),
          skipDuplicates: true,
        });
      }
    });
    return this.get(session, id);
  }

  async priceHistory(productoId: string): Promise<CambioPrecio[]> {
    const producto = await this.tenant.db.producto.findUnique({ where: { id: productoId } });
    if (!producto) throw new NotFoundException('No encontramos ese producto.');
    const changes = await this.tenant.db.cambioPrecio.findMany({
      where: { productoId },
      include: { usuario: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    return changes.map((change) => ({
      id: change.id,
      oldPriceCents: change.oldPriceCents,
      newPriceCents: change.newPriceCents,
      origin: change.origin,
      userName: change.usuario.name,
      createdAt: change.createdAt.toISOString(),
    }));
  }

  private async checkReferences(
    tx: TenantTx,
    { rubroId, proveedorId }: { rubroId?: string | null; proveedorId?: string | null },
  ): Promise<void> {
    if (rubroId && !(await tx.rubro.findFirst({ where: { id: rubroId, isActive: true } }))) {
      throw new BadRequestException('Elegí un rubro activo.');
    }
    if (
      proveedorId &&
      !(await tx.proveedor.findFirst({ where: { id: proveedorId, isActive: true } }))
    ) {
      throw new BadRequestException('Elegí un proveedor activo.');
    }
  }

  private async checkCodes(tx: TenantTx, codes: string[], productoId?: string): Promise<void> {
    const taken = await tx.codigoBarra.findFirst({
      where: { code: { in: codes }, ...(productoId ? { productoId: { not: productoId } } : {}) },
      include: { producto: true },
    });
    if (!taken) return;
    const state = taken.producto.isActive ? '' : ' (desactivado)';
    throw new ConflictException(
      `El código ${taken.code} ya es de "${taken.producto.name}"${state}.`,
    );
  }
}
