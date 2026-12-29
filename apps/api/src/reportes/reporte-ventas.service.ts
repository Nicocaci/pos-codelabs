import { Injectable } from '@nestjs/common';
import {
  addCents,
  averageCents,
  daysBetween,
  sumCents,
  TIME_ZONE,
  type ReporteQuery,
  type ReporteVentas,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import {
  Prisma,
  type EstadoComprobante,
  type EstadoVenta,
  type MedioPago,
} from '../generated/prisma/client';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';
import { salesWhere, SNAPSHOT } from './filters';

/** Ventas de un cajero en un día, separadas en vigentes y anuladas. */
interface SalesRow {
  day: string;
  usuarioId: string;
  status: EstadoVenta;
  count: number;
  totalCents: number;
  discountCents: number;
}

interface PaymentRow {
  method: MedioPago;
  isConfirmed: boolean;
  totalCents: number;
}

interface InvoiceRow {
  /** null si la venta no tiene factura. */
  status: EstadoComprobante | null;
  isTest: boolean;
  count: number;
}

const add = (rows: SalesRow[]) => ({
  salesCount: rows.reduce((sum, { count }) => sum + count, 0),
  totalCents: sumCents(rows.map(({ totalCents }) => totalCents)),
});

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

@Injectable()
export class ReporteVentasService {
  constructor(private readonly tenant: TenantPrismaService) {}

  get(session: ActiveSession, query: ReporteQuery): Promise<ReporteVentas> {
    return this.tenant.db.$transaction(async (tx) => {
      const sales = await this.findSales(tx, session, query);
      const payments = await this.findPayments(tx, session, query);
      const invoices = await this.findInvoices(tx, session, query);
      const itemDiscountCents = await this.findItemDiscounts(tx, session, query);
      const usuarios = await tx.usuario.findMany({
        where: { id: { in: [...new Set(sales.map(({ usuarioId }) => usuarioId))] } },
        select: { id: true, name: true },
      });

      const valid = sales.filter(({ status }) => status === 'CONFIRMADA');
      const voided = add(sales.filter(({ status }) => status === 'ANULADA'));
      const totals = add(valid);
      const byDay = groupBy(valid, ({ day }) => day);
      const byUser = groupBy(sales, ({ usuarioId }) => usuarioId);
      const names = new Map(usuarios.map(({ id, name }) => [id, name]));
      const countInvoices = (isIncluded: (row: InvoiceRow) => boolean) =>
        invoices.filter(isIncluded).reduce((sum, { count }) => sum + count, 0);

      return {
        resumen: {
          ...totals,
          averageCents: averageCents(totals.totalCents, totals.salesCount),
          discountCents: addCents(
            itemDiscountCents,
            ...valid.map(({ discountCents }) => discountCents),
          ),
          voidedCount: voided.salesCount,
          voidedCents: voided.totalCents,
        },
        facturas: {
          authorizedCount: countInvoices(({ status }) => status === 'AUTORIZADO'),
          testCount: countInvoices(({ status, isTest }) => status === 'AUTORIZADO' && isTest),
          pendingCount: countInvoices(({ status }) => status === 'PENDIENTE'),
          rejectedCount: countInvoices(({ status }) => status === 'RECHAZADO'),
          noneCount: countInvoices(({ status }) => status === null || status === 'CANCELADO'),
        },
        dias: daysBetween(query.from, query.to).map((day) => ({
          day,
          ...add(byDay.get(day) ?? []),
        })),
        medios: payments.map(({ method, isConfirmed, totalCents }) => ({
          method,
          qr: method === 'QR' ? (isConfirmed ? 'CONFIRMADO' : 'MANUAL') : null,
          totalCents,
        })),
        cajeros: [...byUser]
          .map(([usuarioId, rows]) => {
            const own = add(rows.filter(({ status }) => status === 'CONFIRMADA'));
            return {
              usuarioId,
              name: names.get(usuarioId) ?? '',
              ...own,
              averageCents: averageCents(own.totalCents, own.salesCount),
              voidedCount: add(rows.filter(({ status }) => status === 'ANULADA')).salesCount,
            };
          })
          .sort((a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name)),
      };
    }, SNAPSHOT);
  }

  private async findSales(
    tx: TenantTx,
    session: ActiveSession,
    query: ReporteQuery,
  ): Promise<SalesRow[]> {
    const rows = await this.tenant.rawSql<SalesRow>(
      tx,
      (comercioId) => Prisma.sql`
        SELECT to_char(v.created_at AT TIME ZONE ${TIME_ZONE}, 'YYYY-MM-DD') AS "day",
          v.usuario_id AS "usuarioId",
          v.status::text AS "status",
          count(*) AS "count",
          sum(v.total_cents) AS "totalCents",
          sum(v.discount_cents) AS "discountCents"
        FROM ventas v
        WHERE ${salesWhere(comercioId, session, query)}
        GROUP BY 1, 2, 3`,
    );
    // La base devuelve los totales como BigInt.
    return rows.map((row) => ({
      ...row,
      count: Number(row.count),
      totalCents: Number(row.totalCents),
      discountCents: Number(row.discountCents),
    }));
  }

  private async findPayments(
    tx: TenantTx,
    session: ActiveSession,
    query: ReporteQuery,
  ): Promise<PaymentRow[]> {
    const rows = await this.tenant.rawSql<PaymentRow>(
      tx,
      (comercioId) => Prisma.sql`
        SELECT p.method::text AS "method",
          (p.method = 'QR' AND c.venta_id IS NOT NULL) AS "isConfirmed",
          sum(p.amount_cents) AS "totalCents"
        FROM ventas v
        JOIN venta_pagos p ON p.comercio_id = v.comercio_id AND p.venta_id = v.id
        LEFT JOIN cobros_qr c ON c.comercio_id = v.comercio_id AND c.venta_id = v.id
        WHERE ${salesWhere(comercioId, session, query)} AND v.status = 'CONFIRMADA'
        GROUP BY 1, 2
        ORDER BY 3 DESC, 1, 2`,
    );
    return rows.map((row) => ({ ...row, totalCents: Number(row.totalCents) }));
  }

  private async findInvoices(
    tx: TenantTx,
    session: ActiveSession,
    query: ReporteQuery,
  ): Promise<InvoiceRow[]> {
    const rows = await this.tenant.rawSql<InvoiceRow>(
      tx,
      (comercioId) => Prisma.sql`
        SELECT f.status::text AS "status",
          coalesce(f.environment = 'HOMOLOGACION', false) AS "isTest",
          count(*) AS "count"
        FROM ventas v
        LEFT JOIN comprobantes f
          ON f.comercio_id = v.comercio_id AND f.venta_id = v.id AND f.kind = 'FACTURA'
        WHERE ${salesWhere(comercioId, session, query)} AND v.status = 'CONFIRMADA'
        GROUP BY 1, 2`,
    );
    return rows.map((row) => ({ ...row, count: Number(row.count) }));
  }

  private async findItemDiscounts(
    tx: TenantTx,
    session: ActiveSession,
    query: ReporteQuery,
  ): Promise<number> {
    const [row] = await this.tenant.rawSql<{ discountCents: bigint }>(
      tx,
      // `discount_cents > 0` permite usar el índice parcial: pocos ítems tienen descuento.
      (comercioId) => Prisma.sql`
        SELECT coalesce(sum(i.discount_cents), 0) AS "discountCents"
        FROM ventas v
        JOIN venta_items i ON i.comercio_id = v.comercio_id AND i.venta_id = v.id
        WHERE ${salesWhere(comercioId, session, query)}
          AND v.status = 'CONFIRMADA' AND i.discount_cents > 0`,
    );
    return Number(row?.discountCents ?? 0);
  }
}
