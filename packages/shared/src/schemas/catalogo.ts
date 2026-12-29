import { z } from 'zod';
import { milliToQuantity, quantityToMilli } from '../money.js';
import { hasTwoDecimals, IdSchema, NameSchema } from './common.js';

/** Tope de precios y costos: $ 20.000.000. */
export const MAX_PRICE_CENTS = 2_000_000_000;
/** Alícuotas de IVA vigentes, en centésimos de punto. */
export const IVA_RATES = [0, 250, 500, 1050, 2100, 2700] as const;
export const DEFAULT_IVA_RATE = 2100;
export const MAX_IMPORT_ROWS = 5000;
const MAX_QUANTITY_MILLI = 1_000_000_000n;

export const ProductNameSchema = z
  .string('Ingresá un nombre')
  .trim()
  .min(1, 'Ingresá un nombre')
  .max(120, 'El nombre admite hasta 120 caracteres');

export const PriceSchema = z
  .int('Ingresá un precio')
  .min(1, 'El precio tiene que ser mayor a cero')
  .max(MAX_PRICE_CENTS, 'El precio es demasiado alto');

export const CostSchema = z
  .int('El costo no es válido')
  .min(0, 'El costo no puede ser negativo')
  .max(MAX_PRICE_CENTS, 'El costo es demasiado alto');

export const IvaRateSchema = z
  .int('Elegí una alícuota de IVA')
  .refine((rate) => (IVA_RATES as readonly number[]).includes(rate), 'Esa alícuota no existe');

export const CodeSchema = z
  .string('El código no es válido')
  .trim()
  .regex(/^[A-Za-z0-9._-]{1,50}$/, 'El código solo admite letras, números, punto y guion');

/** Cantidad con hasta 3 decimales. Viaja como texto para no perder precisión. */
export const QuantitySchema = z.string('Ingresá una cantidad').transform((text, ctx) => {
  try {
    const milli = quantityToMilli(text);
    if (milli <= MAX_QUANTITY_MILLI && milli >= -MAX_QUANTITY_MILLI) return milliToQuantity(milli);
    ctx.addIssue('La cantidad es demasiado grande');
  } catch {
    ctx.addIssue('Ingresá una cantidad válida, con hasta 3 decimales');
  }
  return z.NEVER;
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Admite hasta ${max} caracteres`)
    .transform((value) => value || null)
    .nullable();

export const RubroSchema = z.object({ id: IdSchema, name: z.string(), isActive: z.boolean() });
export type Rubro = z.infer<typeof RubroSchema>;
export const CreateRubroSchema = z.object({ name: NameSchema });
export type CreateRubro = z.infer<typeof CreateRubroSchema>;
export const UpdateRubroSchema = z.object({ name: NameSchema, isActive: z.boolean() }).partial();
export type UpdateRubro = z.infer<typeof UpdateRubroSchema>;

export const ProveedorSchema = RubroSchema.extend({
  phone: z.string().nullable(),
  notes: z.string().nullable(),
});
export type Proveedor = z.infer<typeof ProveedorSchema>;
export const CreateProveedorSchema = z.object({
  name: NameSchema,
  phone: optionalText(40).optional(),
  notes: optionalText(300).optional(),
});
export type CreateProveedor = z.infer<typeof CreateProveedorSchema>;
export const UpdateProveedorSchema = CreateProveedorSchema.extend({
  isActive: z.boolean(),
}).partial();
export type UpdateProveedor = z.infer<typeof UpdateProveedorSchema>;

const ReferenceSchema = z.object({ id: IdSchema, name: z.string() });

/** Lo que ve el POS: sin costo. `stock` es el de la sucursal de la terminal. */
export const PosProductoSchema = z.object({
  id: IdSchema,
  name: z.string(),
  priceCents: z.int(),
  codes: z.array(z.string()),
  stock: z.string(),
});
export type PosProducto = z.infer<typeof PosProductoSchema>;

export const ProductoSchema = PosProductoSchema.extend({
  rubro: ReferenceSchema.nullable(),
  proveedor: ReferenceSchema.nullable(),
  costCents: z.int().nullable(),
  ivaRate: z.int(),
  isActive: z.boolean(),
});
export type Producto = z.infer<typeof ProductoSchema>;

export const ProductoPageSchema = z.object({
  items: z.array(ProductoSchema),
  total: z.int(),
  pageSize: z.int(),
});
export type ProductoPage = z.infer<typeof ProductoPageSchema>;

const productoFields = {
  name: ProductNameSchema,
  rubroId: IdSchema.nullable(),
  proveedorId: IdSchema.nullable(),
  costCents: CostSchema.nullable(),
  priceCents: PriceSchema,
  ivaRate: IvaRateSchema,
  codes: z
    .array(CodeSchema)
    .max(20, 'Un producto admite hasta 20 códigos')
    .transform((codes) => [...new Set(codes)]),
};

export const CreateProductoSchema = z.object({
  ...productoFields,
  rubroId: productoFields.rubroId.default(null),
  proveedorId: productoFields.proveedorId.default(null),
  costCents: productoFields.costCents.default(null),
  ivaRate: productoFields.ivaRate.default(DEFAULT_IVA_RATE),
  codes: productoFields.codes.default([]),
});
export type CreateProducto = z.infer<typeof CreateProductoSchema>;

export const UpdateProductoSchema = z
  .object({ ...productoFields, isActive: z.boolean() })
  .partial();
export type UpdateProducto = z.infer<typeof UpdateProductoSchema>;

export const SearchSchema = z.string().trim().max(120, 'La búsqueda es demasiado larga');

export const ProductoQuerySchema = z.object({
  q: SearchSchema.default(''),
  rubroId: IdSchema.optional(),
  proveedorId: IdSchema.optional(),
  estado: z.enum(['activos', 'inactivos']).default('activos'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});
export type ProductoQuery = z.infer<typeof ProductoQuerySchema>;

/** Sin texto devuelve los primeros productos por nombre. */
export const PosSearchSchema = z.object({ q: SearchSchema.default('') });

export const CambioPrecioSchema = z.object({
  id: IdSchema,
  oldPriceCents: z.int(),
  newPriceCents: z.int(),
  origin: z.enum(['MANUAL', 'IMPORTACION', 'AUMENTO']),
  userName: z.string(),
  createdAt: z.iso.datetime(),
});
export type CambioPrecio = z.infer<typeof CambioPrecioSchema>;

export const StockSucursalSchema = z.object({
  sucursalId: IdSchema,
  sucursalName: z.string(),
  quantity: z.string(),
});
export const MovimientoStockSchema = z.object({
  id: IdSchema,
  sucursalName: z.string(),
  type: z.enum(['AJUSTE', 'IMPORTACION', 'VENTA', 'ANULACION']),
  reason: z.string(),
  delta: z.string(),
  balance: z.string(),
  userName: z.string(),
  createdAt: z.iso.datetime(),
});
export const StockDetailSchema = z.object({
  sucursales: z.array(StockSucursalSchema),
  movements: z.array(MovimientoStockSchema),
});
export type StockDetail = z.infer<typeof StockDetailSchema>;

export const AdjustStockSchema = z.object({
  sucursalId: IdSchema,
  /** SUMAR: ingreso o, en negativo, merma. CONTAR: deja la cantidad contada. */
  mode: z.enum(['SUMAR', 'CONTAR']),
  quantity: QuantitySchema,
  reason: z
    .string('Ingresá el motivo')
    .trim()
    .min(1, 'Ingresá el motivo')
    .max(160, 'El motivo admite hasta 160 caracteres'),
});
export type AdjustStock = z.infer<typeof AdjustStockSchema>;

/** Versión del catálogo que devolvió la vista previa: si cambió, no se aplica. */
const CatalogVersionSchema = z.int().min(0);

export const PriceChangePreviewSchema = z.object({
  percent: z
    .number('Ingresá un porcentaje')
    .min(-90, 'La baja máxima es 90 %')
    .max(500, 'El aumento máximo es 500 %')
    .refine((value) => value !== 0, 'El porcentaje no puede ser cero')
    .refine(hasTwoDecimals, 'El porcentaje admite hasta 2 decimales'),
  rubroId: IdSchema.nullable().default(null),
  proveedorId: IdSchema.nullable().default(null),
  roundToCents: z
    .union([z.literal(1000), z.literal(5000), z.literal(10000)], 'Elegí un redondeo válido')
    .nullable()
    .default(null),
});
export type PriceChangePreviewRequest = z.infer<typeof PriceChangePreviewSchema>;
export const PriceChangeApplySchema = PriceChangePreviewSchema.extend({
  catalogVersion: CatalogVersionSchema,
});
export type PriceChangeApplyRequest = z.infer<typeof PriceChangeApplySchema>;

/** Vista previa: `items` trae como mucho los primeros 200; `total` cuenta todos. */
export const PriceChangeResultSchema = z.object({
  catalogVersion: CatalogVersionSchema,
  total: z.int(),
  items: z.array(
    z.object({
      id: IdSchema,
      name: z.string(),
      oldPriceCents: z.int(),
      newPriceCents: z.int(),
    }),
  ),
});
export type PriceChangeResult = z.infer<typeof PriceChangeResultSchema>;

/** Columnas del Excel, en el orden de la plantilla. */
export const IMPORT_COLUMNS = [
  'codigo',
  'nombre',
  'rubro',
  'proveedor',
  'costo',
  'precio',
  'iva',
  'stock',
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

const CellSchema = z
  .union([z.string().max(300, 'Una celda tiene demasiado texto'), z.number()])
  .nullable()
  .default(null);

export const ImportRowSchema = z.object({
  /** Número de fila en la planilla, para señalar los errores. */
  row: z.int().min(1),
  codigo: CellSchema,
  nombre: CellSchema,
  rubro: CellSchema,
  proveedor: CellSchema,
  costo: CellSchema,
  precio: CellSchema,
  iva: CellSchema,
  stock: CellSchema,
});
export type ImportRow = z.infer<typeof ImportRowSchema>;
export type ImportRowInput = z.input<typeof ImportRowSchema>;

export const ImportPreviewSchema = z.object({
  rows: z
    .array(ImportRowSchema)
    .min(1, 'La planilla no tiene productos')
    .max(MAX_IMPORT_ROWS, `La planilla admite hasta ${MAX_IMPORT_ROWS} filas`),
});
export type ImportPreviewRequest = z.infer<typeof ImportPreviewSchema>;
export const ImportApplySchema = ImportPreviewSchema.extend({
  catalogVersion: CatalogVersionSchema,
});
export type ImportApplyRequest = z.infer<typeof ImportApplySchema>;

export const ImportResultSchema = z.object({
  catalogVersion: CatalogVersionSchema,
  created: z.int(),
  updated: z.int(),
  unchanged: z.int(),
  newRubros: z.array(z.string()),
  newProveedores: z.array(z.string()),
  errors: z.array(z.object({ row: z.int(), message: z.string() })),
  /** Como mucho las primeras 200 filas sin error. */
  items: z.array(
    z.object({
      row: z.int(),
      action: z.enum(['CREAR', 'ACTUALIZAR', 'IGUAL']),
      name: z.string(),
      oldPriceCents: z.int().nullable(),
      priceCents: z.int(),
    }),
  ),
});
export type ImportResult = z.infer<typeof ImportResultSchema>;
