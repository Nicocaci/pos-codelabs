import { z } from 'zod';
import { addDays } from '../dates.js';
import { SearchSchema } from './catalogo.js';
import { DaySchema, IdSchema } from './common.js';
import { MedioPagoSchema } from './ventas.js';

/** Un año, también si es bisiesto. */
export const MAX_REPORT_DAYS = 366;

const PageSchema = z.coerce.number().int().min(1).max(100_000).default(1);

const periodShape = {
  /** Días en que se cobró, en hora de Argentina, ambos incluidos. */
  from: DaySchema,
  to: DaySchema,
  sucursalId: IdSchema.optional(),
};
interface Period {
  from: string;
  to: string;
}
const isOrdered = ({ from, to }: Period) => from <= to;
const NOT_ORDERED = 'La fecha "desde" tiene que ser anterior a la fecha "hasta"';
const isShort = ({ from, to }: Period) => to < addDays(from, MAX_REPORT_DAYS);
const TOO_LONG = 'El período puede ser de hasta un año';

export const ReporteQuerySchema = z
  .object(periodShape)
  .refine(isOrdered, NOT_ORDERED)
  .refine(isShort, TOO_LONG);
export type ReporteQuery = z.infer<typeof ReporteQuerySchema>;

export const ReporteProductosQuerySchema = z
  .object({ ...periodShape, q: SearchSchema.default(''), page: PageSchema })
  .refine(isOrdered, NOT_ORDERED)
  .refine(isShort, TOO_LONG);
export type ReporteProductosQuery = z.infer<typeof ReporteProductosQuerySchema>;

export const StockNegativoQuerySchema = z.object({
  sucursalId: IdSchema.optional(),
  page: PageSchema,
});
export type StockNegativoQuery = z.infer<typeof StockNegativoQuerySchema>;

const totalsShape = { salesCount: z.int(), totalCents: z.int() };
const averageCents = z.int().nullable();

/** Las ventas anuladas solo figuran en los contadores de anuladas. */
export const ReporteVentasSchema = z.object({
  resumen: z.object({
    ...totalsShape,
    /** null si no hubo ventas. */
    averageCents,
    /** Descuentos por producto más los hechos sobre el total. */
    discountCents: z.int(),
    voidedCount: z.int(),
    voidedCents: z.int(),
  }),
  /** Estado de la factura de cada venta vigente: los cuatro suman la cantidad de ventas. */
  facturas: z.object({
    authorizedCount: z.int(),
    /** Cuántas de las facturadas son de homologación, sin valor fiscal. */
    testCount: z.int(),
    pendingCount: z.int(),
    rejectedCount: z.int(),
    /** Ventas hechas sin la facturación activa. */
    noneCount: z.int(),
  }),
  /** Todos los días del período, también los que no tuvieron ventas. */
  dias: z.array(z.object({ day: z.iso.date(), ...totalsShape })),
  medios: z.array(
    z.object({
      method: MedioPagoSchema,
      /** Solo para el QR: confirmado por Mercado Pago o registrado a mano. */
      qr: z.enum(['CONFIRMADO', 'MANUAL']).nullable(),
      totalCents: z.int(),
    }),
  ),
  cajeros: z.array(
    z.object({
      usuarioId: IdSchema,
      name: z.string(),
      ...totalsShape,
      averageCents,
      /** Ventas suyas que se anularon, sin importar quién las anuló. */
      voidedCount: z.int(),
    }),
  ),
});
export type ReporteVentas = z.infer<typeof ReporteVentasSchema>;

export const ReporteProductosSchema = z.object({
  items: z.array(
    z.object({
      productoId: IdSchema,
      /** Nombre actual: un producto renombrado sigue siendo una sola línea. */
      name: z.string(),
      quantity: z.string(),
      /** Con los descuentos del producto, sin los hechos sobre el total de la venta. */
      totalCents: z.int(),
    }),
  ),
  total: z.int(),
  pageSize: z.int(),
  /** De todo el período, sin importar la búsqueda ni la página. */
  totals: z.object({
    productsCents: z.int(),
    saleDiscountCents: z.int(),
    totalCents: z.int(),
  }),
});
export type ReporteProductos = z.infer<typeof ReporteProductosSchema>;

export const StockNegativoSchema = z.object({
  items: z.array(
    z.object({
      productoId: IdSchema,
      name: z.string(),
      isActive: z.boolean(),
      sucursalId: IdSchema,
      sucursalName: z.string(),
      quantity: z.string(),
    }),
  ),
  total: z.int(),
  pageSize: z.int(),
});
export type StockNegativo = z.infer<typeof StockNegativoSchema>;
