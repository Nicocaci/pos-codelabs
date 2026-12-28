import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AdjustStock, StockDetail } from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { Prisma } from '../generated/prisma/client';
import type { TipoMovimientoStock } from '../generated/prisma/enums';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';

/** Quién hace el cambio. Una sesión también sirve. */
type Author = Pick<ActiveSession, 'comercioId' | 'currentUserId'>;

export interface StockChange {
  sucursalId: string;
  /** SUMAR agrega la cantidad (puede ser negativa); CONTAR la reemplaza. */
  mode: 'SUMAR' | 'CONTAR';
  type: TipoMovimientoStock;
  reason: string;
  /** Un producto por fila, sin repetir. Cantidades como texto decimal. */
  items: { productoId: string; quantity: string }[];
}

@Injectable()
export class StockService {
  constructor(private readonly tenant: TenantPrismaService) {}

  /** Cambia el stock de varios productos y deja un movimiento por cada diferencia. */
  async change(tx: TenantTx, author: Author, change: StockChange): Promise<void> {
    const { comercioId, currentUserId: usuarioId } = author;
    const { sucursalId, mode, type, reason } = change;
    if (change.items.length === 0) return;
    // Siempre en el mismo orden: así dos operaciones no se esperan una a la otra.
    const items = change.items.toSorted((x, y) => x.productoId.localeCompare(y.productoId));

    await tx.stock.createMany({
      data: items.map(({ productoId }) => ({ comercioId, sucursalId, productoId })),
      skipDuplicates: true,
    });
    const base = mode === 'SUMAR' ? Prisma.sql`o.quantity` : Prisma.sql`0`;
    // FOR UPDATE ordenado: dos cambios simultáneos se suman bien y no se bloquean entre sí.
    const rows = await this.tenant.rawSql<{ productoId: string; before: string; after: string }>(
      tx,
      (tenantId) => Prisma.sql`
        UPDATE stocks s
        SET quantity = ${base} + v.quantity
        FROM jsonb_to_recordset(${JSON.stringify(items)}::jsonb)
               AS v("productoId" uuid, quantity numeric(12, 3)),
             (
               SELECT id, producto_id, quantity FROM stocks
               WHERE comercio_id = ${tenantId}::uuid
                 AND sucursal_id = ${sucursalId}::uuid
                 AND producto_id = ANY(
                   SELECT (item->>'productoId')::uuid
                   FROM jsonb_array_elements(${JSON.stringify(items)}::jsonb) AS item
                 )
               ORDER BY id
               FOR UPDATE
             ) AS o
        WHERE s.comercio_id = ${tenantId}::uuid AND s.id = o.id AND v."productoId" = o.producto_id
        RETURNING s.producto_id AS "productoId", o.quantity::text AS before,
                  s.quantity::text AS after`,
    );
    const data = rows
      .map(({ productoId, before, after }) => ({
        comercioId,
        sucursalId,
        productoId,
        usuarioId,
        type,
        reason,
        delta: new Prisma.Decimal(after).minus(before),
        balance: new Prisma.Decimal(after),
      }))
      .filter(({ delta }) => !delta.isZero());
    if (data.length > 0) await tx.movimientoStock.createMany({ data });
  }

  async adjust(session: ActiveSession, productoId: string, input: AdjustStock): Promise<void> {
    const { sucursalId, mode, quantity, reason } = input;
    const own = session.currentUser.sucursalId;
    if (own && own !== sucursalId) {
      throw new ForbiddenException('Solo podés ajustar el stock de tu sucursal.');
    }
    await this.tenant.db.$transaction(async (tx) => {
      const sucursal = await tx.sucursal.findFirst({ where: { id: sucursalId, isActive: true } });
      if (!sucursal) throw new NotFoundException('No encontramos esa sucursal.');
      const producto = await tx.producto.findUnique({ where: { id: productoId } });
      if (!producto) throw new NotFoundException('No encontramos ese producto.');
      await this.change(tx, session, {
        sucursalId,
        mode,
        type: 'AJUSTE',
        reason,
        items: [{ productoId, quantity }],
      });
    });
  }

  async detail(productoId: string): Promise<StockDetail> {
    const { db } = this.tenant;
    const producto = await db.producto.findUnique({ where: { id: productoId } });
    if (!producto) throw new NotFoundException('No encontramos ese producto.');
    const [sucursales, movements] = await Promise.all([
      db.sucursal.findMany({
        where: { isActive: true },
        include: { stocks: { where: { productoId } } },
        orderBy: { name: 'asc' },
      }),
      db.movimientoStock.findMany({
        where: { productoId },
        include: { sucursal: true, usuario: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
    ]);
    return {
      sucursales: sucursales.map(({ id, name, stocks }) => ({
        sucursalId: id,
        sucursalName: name,
        quantity: stocks[0]?.quantity.toFixed() ?? '0',
      })),
      movements: movements.map((movement) => ({
        id: movement.id,
        sucursalName: movement.sucursal.name,
        type: movement.type,
        reason: movement.reason,
        delta: movement.delta.toFixed(),
        balance: movement.balance.toFixed(),
        userName: movement.usuario.name,
        createdAt: movement.createdAt.toISOString(),
      })),
    };
  }
}
