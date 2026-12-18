import { ConflictException, Injectable } from '@nestjs/common';
import type { ActiveSession } from '../auth/sessions.service';
import { Prisma } from '../generated/prisma/client';
import type { OrigenPrecio } from '../generated/prisma/enums';
import type { ProductoModel } from '../generated/prisma/models';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';

export type ProductoData = Pick<
  ProductoModel,
  | 'id'
  | 'name'
  | 'searchName'
  | 'rubroId'
  | 'proveedorId'
  | 'costCents'
  | 'priceCents'
  | 'ivaRate'
  | 'isActive'
>;

export interface PriceChange {
  productoId: string;
  oldPriceCents: number;
  newPriceCents: number;
}

/** Toda escritura de productos pasa por acá: una a la vez por comercio y con historial. */
@Injectable()
export class CatalogWriter {
  constructor(private readonly tenant: TenantPrismaService) {}

  /**
   * Ejecuta `action` en una transacción que bloquea el catálogo del comercio (no las ventas).
   * Con `expectedVersion`, falla si el catálogo cambió desde la vista previa; así tampoco
   * se aplica dos veces el mismo pedido.
   */
  write<T>(
    { comercioId }: ActiveSession,
    action: (tx: TenantTx) => Promise<T>,
    expectedVersion?: number,
  ): Promise<T> {
    return this.tenant.db.$transaction(
      async (tx) => {
        const { catalogVersion } = await tx.comercio.update({
          where: { id: comercioId },
          data: { catalogVersion: { increment: 1 } },
          select: { catalogVersion: true },
        });
        if (expectedVersion !== undefined && catalogVersion !== expectedVersion + 1) {
          throw new ConflictException(
            'El catálogo cambió desde la vista previa. Revisala de nuevo antes de aplicar.',
          );
        }
        return action(tx);
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
  }

  async version({ comercioId }: ActiveSession): Promise<number> {
    const comercio = await this.tenant.db.comercio.findUniqueOrThrow({
      where: { id: comercioId },
      select: { catalogVersion: true },
    });
    return comercio.catalogVersion;
  }

  /** Actualiza muchos productos en una sola consulta. */
  async updateProductos(tx: TenantTx, productos: ProductoData[]): Promise<void> {
    if (productos.length === 0) return;
    await this.tenant.rawSql(
      tx,
      (comercioId) => Prisma.sql`
        UPDATE productos p
        SET name = v.name,
            search_name = v."searchName",
            rubro_id = v."rubroId",
            proveedor_id = v."proveedorId",
            cost_cents = v."costCents",
            price_cents = v."priceCents",
            iva_rate = v."ivaRate",
            is_active = v."isActive",
            updated_at = now()
        FROM jsonb_to_recordset(${JSON.stringify(productos)}::jsonb) AS v(
          id uuid, name text, "searchName" text, "rubroId" uuid, "proveedorId" uuid,
          "costCents" int, "priceCents" int, "ivaRate" int, "isActive" boolean
        )
        WHERE p.comercio_id = ${comercioId}::uuid AND p.id = v.id`,
    );
  }

  async recordPrices(
    tx: TenantTx,
    session: ActiveSession,
    origin: OrigenPrecio,
    changes: PriceChange[],
  ): Promise<void> {
    const { comercioId, currentUserId: usuarioId } = session;
    const data = changes
      .filter((change) => change.oldPriceCents !== change.newPriceCents)
      .map((change) => ({ ...change, comercioId, usuarioId, origin }));
    if (data.length > 0) await tx.cambioPrecio.createMany({ data });
  }
}
