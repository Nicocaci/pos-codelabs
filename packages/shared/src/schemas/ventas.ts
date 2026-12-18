import { z } from 'zod';
import { quantityToMilli } from '../money.js';
import { MAX_PRICE_CENTS, QuantitySchema } from './catalogo.js';
import { hasTwoDecimals, IdSchema, NameSchema } from './common.js';

/** Tope del efectivo inicial y contado: $ 10.000.000.000. */
const CashSchema = z
  .int('Ingresá un importe')
  .min(0, 'El importe no puede ser negativo')
  .max(1_000_000_000_000, 'El importe es demasiado alto');

export const MedioPagoSchema = z.enum(
  ['EFECTIVO', 'QR', 'DEBITO', 'CREDITO', 'TRANSFERENCIA'],
  'Elegí un medio de pago',
);
export type MedioPago = z.infer<typeof MedioPagoSchema>;
export const MEDIO_PAGO_NAMES: Record<MedioPago, string> = {
  EFECTIVO: 'Efectivo',
  QR: 'QR',
  DEBITO: 'Débito',
  CREDITO: 'Crédito',
  TRANSFERENCIA: 'Transferencia',
};

const RefSchema = z.object({ id: IdSchema, name: z.string() });

// Cajas

export const CajaSchema = z.object({
  id: IdSchema,
  name: z.string(),
  isActive: z.boolean(),
  sucursal: RefSchema,
  isOpen: z.boolean(),
});
export type Caja = z.infer<typeof CajaSchema>;
export const CreateCajaSchema = z.object({ sucursalId: IdSchema, name: NameSchema });
export type CreateCaja = z.infer<typeof CreateCajaSchema>;
export const UpdateCajaSchema = z.object({ name: NameSchema, isActive: z.boolean() }).partial();
export type UpdateCaja = z.infer<typeof UpdateCajaSchema>;
export const ChooseCajaSchema = z.object({ cajaId: IdSchema });
export type ChooseCaja = z.infer<typeof ChooseCajaSchema>;

// Turnos

/** Todo lo que necesita la terminal para saber qué pantalla mostrar. */
export const PosStatusSchema = z.object({
  /** null si hay varias cajas y todavía no se eligió. */
  caja: RefSchema.nullable(),
  cajas: z.array(RefSchema),
  turno: z
    .object({ id: IdSchema, openedAt: z.iso.datetime(), openedByName: z.string() })
    .nullable(),
  ticketWidthMm: z.int(),
  /** Tope de descuento de quien atiende; null si no tiene. */
  maxDiscountPercent: z.number().nullable(),
});
export type PosStatus = z.infer<typeof PosStatusSchema>;

export const OpenTurnoSchema = z.object({ initialCashCents: CashSchema });
export type OpenTurno = z.infer<typeof OpenTurnoSchema>;
export const CloseTurnoSchema = z.object({ turnoId: IdSchema, countedCashCents: CashSchema });
export type CloseTurno = z.infer<typeof CloseTurnoSchema>;

export const TurnoSummarySchema = z.object({
  id: IdSchema,
  cajaName: z.string(),
  openedAt: z.iso.datetime(),
  openedByName: z.string(),
  closedAt: z.iso.datetime().nullable(),
  closedByName: z.string().nullable(),
  initialCashCents: z.int(),
  /** Efectivo inicial más el cobrado, menos el de las ventas anuladas. */
  expectedCashCents: z.int(),
  countedCashCents: z.int().nullable(),
  salesCount: z.int(),
  voidedCount: z.int(),
  totals: z.array(z.object({ method: MedioPagoSchema, amountCents: z.int() })),
});
export type TurnoSummary = z.infer<typeof TurnoSummarySchema>;

// Ventas

export const DiscountSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('PERCENT'),
    value: z
      .number('Ingresá un porcentaje')
      .gt(0, 'El descuento tiene que ser mayor a cero')
      .max(100, 'El descuento máximo es 100 %')
      .refine(hasTwoDecimals, 'El porcentaje admite hasta 2 decimales'),
  }),
  z.object({
    type: z.literal('AMOUNT'),
    value: z
      .int('Ingresá un importe')
      .min(1, 'El descuento tiene que ser mayor a cero')
      .max(MAX_PRICE_CENTS, 'El descuento es demasiado alto'),
  }),
]);
export type Discount = z.infer<typeof DiscountSchema>;

export const SaleQuantitySchema = QuantitySchema.refine(
  (value) => quantityToMilli(value) > 0n,
  'La cantidad tiene que ser mayor a cero',
).refine((value) => quantityToMilli(value) <= 10_000_000n, 'La cantidad máxima es 10.000');

export const PaymentInputSchema = z.object({
  method: MedioPagoSchema,
  /** Lo que entrega el cliente. En efectivo puede superar el total. */
  amountCents: z
    .int('Ingresá un importe')
    .min(1, 'El importe tiene que ser mayor a cero')
    .max(MAX_PRICE_CENTS, 'El importe es demasiado alto'),
});
export type PaymentInput = z.infer<typeof PaymentInputSchema>;

const isUnique = (values: string[]) => new Set(values).size === values.length;

export const CreateVentaSchema = z.object({
  /** Lo genera la pantalla una vez por cobro: repetirlo devuelve la misma venta. */
  requestId: IdSchema,
  items: z
    .array(
      z.object({
        productoId: IdSchema,
        quantity: SaleQuantitySchema,
        /** Precio que vio el cajero: si ya no es ese, no se cobra. */
        unitPriceCents: z.int(),
        discount: DiscountSchema.nullable().default(null),
      }),
    )
    .min(1, 'Agregá al menos un producto')
    .max(200, 'Una venta admite hasta 200 productos distintos')
    .refine((items) => isUnique(items.map((i) => i.productoId)), 'Hay un producto repetido'),
  discount: DiscountSchema.nullable().default(null),
  payments: z
    .array(PaymentInputSchema)
    .min(1, 'Elegí un medio de pago')
    .refine((payments) => isUnique(payments.map((p) => p.method)), 'Hay un medio repetido'),
});
export type CreateVenta = z.infer<typeof CreateVentaSchema>;
export type CreateVentaInput = z.input<typeof CreateVentaSchema>;

export const VoidVentaSchema = z.object({
  reason: z
    .string('Ingresá el motivo')
    .trim()
    .min(1, 'Ingresá el motivo')
    .max(160, 'El motivo admite hasta 160 caracteres'),
});
export type VoidVenta = z.infer<typeof VoidVentaSchema>;

const PaymentSchema = z.object({
  method: MedioPagoSchema,
  amountCents: z.int(),
  receivedCents: z.int(),
});

export const VentaSummarySchema = z.object({
  id: IdSchema,
  number: z.int(),
  createdAt: z.iso.datetime(),
  userName: z.string(),
  totalCents: z.int(),
  payments: z.array(PaymentSchema),
  /** null si la venta está vigente. */
  voided: z.object({ at: z.iso.datetime(), userName: z.string(), reason: z.string() }).nullable(),
});
export type VentaSummary = z.infer<typeof VentaSummarySchema>;

/** Venta completa, con lo necesario para el ticket. */
export const VentaSchema = VentaSummarySchema.extend({
  comercioName: z.string(),
  sucursalName: z.string(),
  sucursalAddress: z.string().nullable(),
  items: z.array(
    z.object({
      name: z.string(),
      quantity: z.string(),
      unitPriceCents: z.int(),
      discountCents: z.int(),
      totalCents: z.int(),
    }),
  ),
  subtotalCents: z.int(),
  discountCents: z.int(),
  changeCents: z.int(),
});
export type Venta = z.infer<typeof VentaSchema>;

/** Ventas del turno, de la más nueva a la más vieja. `before` pide las anteriores a un número. */
export const VentaQuerySchema = z.object({ before: z.coerce.number().int().min(1).optional() });
export type VentaQuery = z.infer<typeof VentaQuerySchema>;

/** Para actualizar el carrito: ids separados por coma. */
export const ProductoIdsSchema = z.object({
  ids: z
    .string()
    .transform((ids) => ids.split(','))
    .pipe(z.array(IdSchema).max(200, 'Son demasiados productos')),
});
