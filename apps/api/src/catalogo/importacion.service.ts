import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import {
  DEFAULT_IVA_RATE,
  normalizeText,
  type ImportApplyRequest,
  type ImportPreviewRequest,
  type ImportResult,
  type ImportRow,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { onUniqueConflict } from '../common/prisma-errors';
import { Prisma } from '../generated/prisma/client';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';
import { CatalogWriter, type ProductoData } from './catalog-writer';
import { parseRow, RowError, type ParsedRow } from './import-row';
import { StockService } from './stock.service';

const RESULT_ITEMS = 200;

type Reader = Pick<TenantTx, 'codigoBarra' | 'rubro' | 'proveedor'>;

/** Rubro o proveedor de la planilla, existente o por crear. */
interface Group {
  id: string;
  name: string;
  searchName: string;
  isActive: boolean;
  isNew: boolean;
}

interface PlannedRow {
  row: number;
  action: 'CREAR' | 'ACTUALIZAR' | 'IGUAL';
  code?: string;
  data: ProductoData;
  oldPriceCents: number | null;
  /** Cantidad contada, solo si cambia. */
  stock?: string;
}

interface Plan {
  rows: PlannedRow[];
  rubros: Group[];
  proveedores: Group[];
  errors: { row: number; message: string }[];
}

@Injectable()
export class ImportacionService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly writer: CatalogWriter,
    private readonly stock: StockService,
  ) {}

  async preview(session: ActiveSession, { rows }: ImportPreviewRequest): Promise<ImportResult> {
    const catalogVersion = await this.writer.version(session);
    return this.toResult(catalogVersion, await this.plan(this.tenant.db, session, rows));
  }

  /** Guarda todo o nada. El stock de la planilla va a la sucursal de la sesión. */
  apply(session: ActiveSession, request: ImportApplyRequest): Promise<ImportResult> {
    const { comercioId, sucursalId } = session;
    const save = async (tx: TenantTx) => {
      const plan = await this.plan(tx, session, request.rows);
      if (plan.errors.length > 0) {
        throw new BadRequestException('La planilla tiene errores. Corregilos y volvé a cargarla.');
      }
      const toCreate = ({ id, name, searchName }: Group) => ({ id, name, searchName, comercioId });
      const isNew = (group: Group) => group.isNew;
      const toReactivate = (groups: Group[]) => ({
        where: { id: { in: groups.filter((g) => !g.isNew && !g.isActive).map((g) => g.id) } },
        data: { isActive: true },
      });
      await tx.rubro.createMany({ data: plan.rubros.filter(isNew).map(toCreate) });
      await tx.rubro.updateMany(toReactivate(plan.rubros));
      await tx.proveedor.createMany({ data: plan.proveedores.filter(isNew).map(toCreate) });
      await tx.proveedor.updateMany(toReactivate(plan.proveedores));

      const created = plan.rows.filter((row) => row.action === 'CREAR');
      const updated = plan.rows.filter((row) => row.action === 'ACTUALIZAR');
      await tx.producto.createMany({ data: created.map(({ data }) => ({ ...data, comercioId })) });
      await tx.codigoBarra.createMany({
        data: created.flatMap(({ code, data }) =>
          code ? [{ comercioId, productoId: data.id, code }] : [],
        ),
      });
      await this.writer.updateProductos(
        tx,
        updated.map(({ data }) => data),
      );
      await this.writer.recordPrices(
        tx,
        session,
        'IMPORTACION',
        updated.map(({ data, oldPriceCents }) => ({
          productoId: data.id,
          oldPriceCents: oldPriceCents ?? data.priceCents,
          newPriceCents: data.priceCents,
        })),
      );
      await this.stock.change(tx, session, {
        sucursalId,
        mode: 'CONTAR',
        type: 'IMPORTACION',
        reason: 'Importación de Excel',
        items: plan.rows.flatMap(({ data, stock }) =>
          stock === undefined ? [] : [{ productoId: data.id, quantity: stock }],
        ),
      });
      return this.toResult(request.catalogVersion + 1, plan);
    };
    return onUniqueConflict('Alguien más está editando el catálogo. Probá de nuevo.', () =>
      this.writer.write(session, save, request.catalogVersion),
    );
  }

  private async plan(db: Reader, session: ActiveSession, rows: ImportRow[]): Promise<Plan> {
    const errors: Plan['errors'] = [];
    const attempt = <T>(row: number, action: () => T): T[] => {
      try {
        return [action()];
      } catch (error) {
        if (!(error instanceof RowError)) throw error;
        errors.push({ row, message: error.message });
        return [];
      }
    };

    const parsed = rows.flatMap((row) => attempt(row.row, () => parseRow(row)));
    const codes = parsed.flatMap(({ code }) => (code ? [code] : []));
    const found = await db.codigoBarra.findMany({
      where: { code: { in: codes } },
      include: {
        producto: { include: { stocks: { where: { sucursalId: session.sucursalId } } } },
      },
    });
    const productoByCode = new Map(found.map(({ code, producto }) => [code, producto]));
    const rubros = await this.groups(db.rubro, parsed, 'rubro');
    const proveedores = await this.groups(db.proveedor, parsed, 'proveedor');

    const rowByCode = new Map<string, number>();
    const rowByProducto = new Map<string, number>();
    const checkRepeated = (seen: Map<string, number>, key: string, row: number, what: string) => {
      const previous = seen.get(key);
      if (previous !== undefined) throw new RowError(`${what} ya está en la fila ${previous}`);
      seen.set(key, row);
    };

    const planRow = (parsedRow: ParsedRow): PlannedRow => {
      const { row, code, name, stock } = parsedRow;
      if (code) checkRepeated(rowByCode, code, row, `El código ${code}`);
      const current = code ? productoByCode.get(code) : undefined;
      const rubroId = parsedRow.rubro && rubros.get(normalizeText(parsedRow.rubro))?.id;
      const proveedorId =
        parsedRow.proveedor && proveedores.get(normalizeText(parsedRow.proveedor))?.id;

      if (!current) {
        if (!name) throw new RowError('Falta el nombre');
        if (parsedRow.priceCents === undefined) throw new RowError('Falta el precio');
        return {
          row,
          action: 'CREAR',
          code,
          oldPriceCents: null,
          stock,
          data: {
            id: randomUUID(),
            name,
            searchName: normalizeText(name),
            rubroId: rubroId || null,
            proveedorId: proveedorId || null,
            costCents: parsedRow.costCents ?? null,
            priceCents: parsedRow.priceCents,
            ivaRate: parsedRow.ivaRate ?? DEFAULT_IVA_RATE,
            isActive: true,
          },
        };
      }

      checkRepeated(rowByProducto, current.id, row, `El producto "${current.name}"`);
      const data: ProductoData = {
        id: current.id,
        name: name ?? current.name,
        searchName: name ? normalizeText(name) : current.searchName,
        rubroId: rubroId || current.rubroId,
        proveedorId: proveedorId || current.proveedorId,
        costCents: parsedRow.costCents ?? current.costCents,
        priceCents: parsedRow.priceCents ?? current.priceCents,
        ivaRate: parsedRow.ivaRate ?? current.ivaRate,
        // Si vuelve a estar en la lista, se vende de nuevo.
        isActive: true,
      };
      const before = new Prisma.Decimal(current.stocks[0]?.quantity ?? 0);
      const newStock = stock !== undefined && !before.equals(stock) ? stock : undefined;
      const hasChanges = (Object.keys(data) as (keyof ProductoData)[]).some(
        (key) => data[key] !== current[key],
      );
      return {
        row,
        action: hasChanges || newStock !== undefined ? 'ACTUALIZAR' : 'IGUAL',
        code,
        data,
        oldPriceCents: current.priceCents,
        stock: newStock,
      };
    };

    const planned = parsed.flatMap((row) => attempt(row.row, () => planRow(row)));
    errors.sort((a, b) => a.row - b.row);
    return {
      rows: planned,
      rubros: [...rubros.values()],
      proveedores: [...proveedores.values()],
      errors,
    };
  }

  /** Busca los rubros o proveedores de la planilla y prepara los que faltan. */
  private async groups(
    delegate: {
      findMany(args: { where: { searchName: { in: string[] } } }): Promise<Omit<Group, 'isNew'>[]>;
    },
    rows: ParsedRow[],
    column: 'rubro' | 'proveedor',
  ): Promise<Map<string, Group>> {
    const names = new Map<string, string>();
    for (const row of rows) {
      const name = row[column];
      if (name && !names.has(normalizeText(name))) names.set(normalizeText(name), name);
    }
    const existing = await delegate.findMany({ where: { searchName: { in: [...names.keys()] } } });
    const groups = new Map<string, Group>();
    for (const [searchName, name] of names) {
      groups.set(searchName, { id: randomUUID(), name, searchName, isActive: true, isNew: true });
    }
    for (const group of existing) groups.set(group.searchName, { ...group, isNew: false });
    return groups;
  }

  private toResult(catalogVersion: number, plan: Plan): ImportResult {
    const count = (action: PlannedRow['action']) =>
      plan.rows.filter((row) => row.action === action).length;
    const newNames = (groups: Group[]) => groups.filter((g) => g.isNew).map((g) => g.name);
    return {
      catalogVersion,
      created: count('CREAR'),
      updated: count('ACTUALIZAR'),
      unchanged: count('IGUAL'),
      newRubros: newNames(plan.rubros),
      newProveedores: newNames(plan.proveedores),
      errors: plan.errors,
      items: plan.rows.slice(0, RESULT_ITEMS).map(({ row, action, data, oldPriceCents }) => ({
        row,
        action,
        name: data.name,
        oldPriceCents,
        priceCents: data.priceCents,
      })),
    };
  }
}
