import { Injectable } from '@nestjs/common';
import {
  normalizeText,
  type ReporteProductos,
  type ReporteProductosQuery,
  type StockNegativo,
  type StockNegativoQuery,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { escapeLike } from '../common/like';
import { Prisma } from '../generated/prisma/client';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { salesWhere, SNAPSHOT, sucursalFilters } from './filters';

const PAGE_SIZE = 50;

/** Condición sobre `productos p`: como en el catálogo, por palabras del nombre o por código. */
function searchSql(q: string): Prisma.Sql {
  if (!q) return Prisma.empty;
  const words = normalizeText(q)
    .split(' ')
    .map((word) => Prisma.sql`p.search_name LIKE ${`%${escapeLike(word)}%`}`);
  return Prisma.sql`AND ((${Prisma.join(words, ' AND ')}) OR EXISTS (
    SELECT 1 FROM codigos_barra c
    WHERE c.comercio_id = p.comercio_id AND c.producto_id = p.id
      AND c.code LIKE ${`${escapeLike(q)}%`}))`;
}

@Injectable()
export class ReporteProductosService {
  constructor(private readonly tenant: TenantPrismaService) {}

  /** Productos vendidos, de mayor a menor importe. */
  get(session: ActiveSession, query: ReporteProductosQuery): Promise<ReporteProductos> {
    return this.tenant.db.$transaction(async (tx) => {
      const rows = await this.tenant.rawSql<{
        productoId: string;
        name: string;
        quantity: Prisma.Decimal;
        totalCents: bigint;
        total: bigint;
      }>(
        tx,
        (comercioId) => Prisma.sql`
          SELECT p.id AS "productoId", p.name AS "name",
            s.quantity AS "quantity", s.total_cents AS "totalCents",
            count(*) OVER () AS "total"
          FROM (
            SELECT i.producto_id, sum(i.quantity) AS quantity, sum(i.total_cents) AS total_cents
            FROM ventas v
            JOIN venta_items i ON i.comercio_id = v.comercio_id AND i.venta_id = v.id
            WHERE ${salesWhere(comercioId, session, query)} AND v.status = 'CONFIRMADA'
            GROUP BY i.producto_id
          ) s
          JOIN productos p ON p.comercio_id = ${comercioId}::uuid AND p.id = s.producto_id
          WHERE true ${searchSql(query.q)}
          ORDER BY s.total_cents DESC, p.search_name, p.id
          LIMIT ${PAGE_SIZE} OFFSET ${(query.page - 1) * PAGE_SIZE}`,
      );
      const [totals] = await this.tenant.rawSql<Record<keyof ReporteProductos['totals'], bigint>>(
        tx,
        (comercioId) => Prisma.sql`
          SELECT coalesce(sum(v.subtotal_cents), 0) AS "productsCents",
            coalesce(sum(v.discount_cents), 0) AS "saleDiscountCents",
            coalesce(sum(v.total_cents), 0) AS "totalCents"
          FROM ventas v
          WHERE ${salesWhere(comercioId, session, query)} AND v.status = 'CONFIRMADA'`,
      );
      return {
        items: rows.map(({ productoId, name, quantity, totalCents }) => ({
          productoId,
          name,
          quantity: quantity.toFixed(),
          totalCents: Number(totalCents),
        })),
        total: Number(rows[0]?.total ?? 0),
        pageSize: PAGE_SIZE,
        totals: {
          productsCents: Number(totals?.productsCents ?? 0),
          saleDiscountCents: Number(totals?.saleDiscountCents ?? 0),
          totalCents: Number(totals?.totalCents ?? 0),
        },
      };
    }, SNAPSHOT);
  }

  /** Stock de ahora, sin importar el período. Incluye productos desactivados. */
  async negativeStock(
    session: ActiveSession,
    { sucursalId, page }: StockNegativoQuery,
  ): Promise<StockNegativo> {
    const where = {
      quantity: { lt: 0 },
      AND: sucursalFilters(session, sucursalId).map((id) => ({ sucursalId: id })),
    } satisfies Prisma.StockWhereInput;
    const [rows, total] = await Promise.all([
      this.tenant.db.stock.findMany({
        where,
        include: {
          producto: { select: { name: true, isActive: true } },
          sucursal: { select: { name: true } },
        },
        orderBy: [{ quantity: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.tenant.db.stock.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({
        productoId: row.productoId,
        name: row.producto.name,
        isActive: row.producto.isActive,
        sucursalId: row.sucursalId,
        sucursalName: row.sucursal.name,
        quantity: row.quantity.toFixed(),
      })),
      total,
      pageSize: PAGE_SIZE,
    };
  }
}
