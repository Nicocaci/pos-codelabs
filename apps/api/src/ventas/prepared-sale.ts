import { CustomerSchema, MedioPagoSchema } from '@codelabs-pos/shared';
import { z } from 'zod';

const CentsSchema = z.int();

/**
 * Venta ya controlada y calculada, lista para guardar. Un cobro con QR la conserva así hasta
 * que el cliente paga: un cambio de precio en el medio no la modifica.
 */
export const PreparedSaleSchema = z.object({
  items: z.array(
    z.object({
      productoId: z.string(),
      name: z.string(),
      quantity: z.string(),
      unitPriceCents: CentsSchema,
      costCents: CentsSchema.nullable(),
      ivaRate: z.int(),
      discountCents: CentsSchema,
      totalCents: CentsSchema,
    }),
  ),
  subtotalCents: CentsSchema,
  discountCents: CentsSchema,
  totalCents: CentsSchema,
  payments: z.array(
    z.object({
      method: MedioPagoSchema,
      amountCents: CentsSchema,
      receivedCents: CentsSchema,
    }),
  ),
  customer: CustomerSchema.nullable(),
});
export type PreparedSale = z.infer<typeof PreparedSaleSchema>;
