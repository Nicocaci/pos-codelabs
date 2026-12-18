import { BadRequestException, Injectable } from '@nestjs/common';
import {
  changePriceByPercent,
  MAX_PRICE_CENTS,
  type PriceChangeApplyRequest,
  type PriceChangePreviewRequest,
  type PriceChangeResult,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';
import { CatalogWriter } from './catalog-writer';

const PREVIEW_ITEMS = 200;

@Injectable()
export class AumentosService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly writer: CatalogWriter,
  ) {}

  async preview(
    session: ActiveSession,
    request: PriceChangePreviewRequest,
  ): Promise<PriceChangeResult> {
    // La versión se lee antes: si algo cambia en el medio, aplicar va a fallar y no al revés.
    const catalogVersion = await this.writer.version(session);
    return this.toResult(catalogVersion, await this.calculate(this.tenant.db, request));
  }

  apply(session: ActiveSession, request: PriceChangeApplyRequest): Promise<PriceChangeResult> {
    return this.writer.write(
      session,
      async (tx) => {
        const changes = await this.calculate(tx, request);
        if (changes.length === 0) {
          throw new BadRequestException('No hay productos activos para cambiar.');
        }
        await this.writer.updateProductos(
          tx,
          changes.map(({ producto, priceCents }) => ({ ...producto, priceCents })),
        );
        await this.writer.recordPrices(
          tx,
          session,
          'AUMENTO',
          changes.map(({ producto, priceCents }) => ({
            productoId: producto.id,
            oldPriceCents: producto.priceCents,
            newPriceCents: priceCents,
          })),
        );
        return this.toResult(request.catalogVersion + 1, changes);
      },
      request.catalogVersion,
    );
  }

  private async calculate(
    db: Pick<TenantTx, 'producto'>,
    { percent, rubroId, proveedorId, roundToCents }: PriceChangePreviewRequest,
  ) {
    const productos = await db.producto.findMany({
      where: {
        isActive: true,
        ...(rubroId ? { rubroId } : {}),
        ...(proveedorId ? { proveedorId } : {}),
      },
      orderBy: [{ searchName: 'asc' }, { id: 'asc' }],
      omit: { comercioId: true, createdAt: true, updatedAt: true },
    });
    return productos
      .map((producto) => {
        const priceCents = changePriceByPercent(producto.priceCents, percent, roundToCents);
        if (priceCents > MAX_PRICE_CENTS) {
          throw new BadRequestException(`El precio de "${producto.name}" quedaría demasiado alto.`);
        }
        // Una baja nunca deja el precio en cero.
        return { producto, priceCents: Math.max(priceCents, 1) };
      })
      .filter(({ producto, priceCents }) => priceCents !== producto.priceCents);
  }

  private toResult(
    catalogVersion: number,
    changes: Awaited<ReturnType<AumentosService['calculate']>>,
  ): PriceChangeResult {
    return {
      catalogVersion,
      total: changes.length,
      items: changes.slice(0, PREVIEW_ITEMS).map(({ producto, priceCents }) => ({
        id: producto.id,
        name: producto.name,
        oldPriceCents: producto.priceCents,
        newPriceCents: priceCents,
      })),
    };
  }
}
