import { z } from 'zod';
import { subtractCents, sumCents, type Cents } from '../money.js';
import { IdSchema } from './common.js';
import { CashSchema, MedioPagoSchema, ReasonSchema, VentaSummarySchema } from './ventas.js';

/** Billetes que se cuentan de a uno, en pesos. Los más chicos van junto con las monedas. */
export const BILLS = [20000, 10000, 2000, 1000, 500, 200, 100] as const;

const BillCountSchema = z.object({
  value: z.literal([...BILLS], 'Ese billete no existe'),
  count: z
    .int('La cantidad de billetes no es válida')
    .min(1, 'La cantidad de billetes no es válida')
    .max(100_000, 'La cantidad de billetes es demasiado alta'),
});
export type BillCount = z.infer<typeof BillCountSchema>;

export const billsTotal = (bills: readonly BillCount[]): Cents =>
  sumCents(bills.map(({ value, count }) => value * 100 * count));

/** Lo contado que no son billetes de la lista: monedas y billetes chicos. */
export const coinsTotal = (countedCashCents: Cents, bills: readonly BillCount[]): Cents =>
  subtractCents(countedCashCents, billsTotal(bills));

const countShape = {
  turnoId: IdSchema,
  countedCashCents: CashSchema,
  /** null si se escribió el total sin contar billete por billete. */
  bills: z
    .array(BillCountSchema)
    .refine(
      (bills) => new Set(bills.map(({ value }) => value)).size === bills.length,
      'Hay un billete repetido',
    )
    .nullable()
    .default(null),
};
const isCountValid = (count: { countedCashCents: number; bills: BillCount[] | null }) =>
  billsTotal(count.bills ?? []) <= count.countedCashCents;
const INVALID_COUNT = 'El total no coincide con los billetes';

// Arqueos y cierre

export const CreateArqueoSchema = z.object(countShape).refine(isCountValid, INVALID_COUNT);
export type CreateArqueo = z.infer<typeof CreateArqueoSchema>;

export const CloseTurnoSchema = z
  .object({
    ...countShape,
    note: z.string().trim().max(300, 'La observación admite hasta 300 caracteres').default(''),
  })
  .refine(isCountValid, INVALID_COUNT);
export type CloseTurno = z.infer<typeof CloseTurnoSchema>;

export const ArqueoSchema = z.object({
  id: IdSchema,
  type: z.enum(['PARCIAL', 'CIERRE']),
  createdAt: z.iso.datetime(),
  userName: z.string(),
  countedCashCents: z.int(),
  bills: z.array(BillCountSchema).nullable(),
  /** null para el cajero con el turno abierto: cuenta sin saber cuánto debería haber. */
  expectedCashCents: z.int().nullable(),
});
export type Arqueo = z.infer<typeof ArqueoSchema>;

// Ingresos y retiros de efectivo

export const CashMovementTypeSchema = z.enum(['INGRESO', 'RETIRO'], 'Elegí ingreso o retiro');
export type CashMovementType = z.infer<typeof CashMovementTypeSchema>;

export const CreateCashMovementSchema = z.object({
  /** Lo genera la pantalla: repetirlo devuelve el movimiento ya guardado. */
  requestId: IdSchema,
  type: CashMovementTypeSchema,
  amountCents: CashSchema.min(1, 'El importe tiene que ser mayor a cero'),
  reason: ReasonSchema,
});
export type CreateCashMovement = z.infer<typeof CreateCashMovementSchema>;

export const CashMovementSchema = z.object({
  id: IdSchema,
  type: CashMovementTypeSchema,
  amountCents: z.int(),
  reason: z.string(),
  createdAt: z.iso.datetime(),
  userName: z.string(),
  /** null si está vigente. */
  voided: z.object({ at: z.iso.datetime(), userName: z.string(), reason: z.string() }).nullable(),
});
export type CashMovement = z.infer<typeof CashMovementSchema>;

// Resumen del turno

export const TurnoSummarySchema = z.object({
  id: IdSchema,
  comercioName: z.string(),
  sucursalName: z.string(),
  cajaName: z.string(),
  openedAt: z.iso.datetime(),
  openedByName: z.string(),
  closedAt: z.iso.datetime().nullable(),
  closedByName: z.string().nullable(),
  initialCashCents: z.int(),
  /**
   * Efectivo inicial, más el de las ventas y los ingresos, menos los retiros.
   * null para el cajero hasta que cierra.
   */
  expectedCashCents: z.int().nullable(),
  countedCashCents: z.int().nullable(),
  closingNote: z.string().nullable(),
  salesCount: z.int(),
  voidedCount: z.int(),
  /** Ventas por medio de pago, sin las anuladas. Al cajero le falta el efectivo hasta que cierra. */
  totals: z.array(z.object({ method: MedioPagoSchema, amountCents: z.int() })),
  incomeCents: z.int(),
  withdrawalCents: z.int(),
  movements: z.array(CashMovementSchema),
  arqueos: z.array(ArqueoSchema),
});
export type TurnoSummary = z.infer<typeof TurnoSummarySchema>;

// Historial de cierres

const DaySchema = z.iso.date('La fecha no es válida');

export const CierreQuerySchema = z.object({
  /** Días de cierre en hora de Argentina, ambos incluidos. */
  from: DaySchema.optional(),
  to: DaySchema.optional(),
  sucursalId: IdSchema.optional(),
  cajaId: IdSchema.optional(),
  /** Último cierre de la página anterior. */
  after: IdSchema.optional(),
});
export type CierreQuery = z.infer<typeof CierreQuerySchema>;

export const CierreSchema = z.object({
  id: IdSchema,
  sucursalName: z.string(),
  cajaName: z.string(),
  openedAt: z.iso.datetime(),
  closedAt: z.iso.datetime(),
  closedByName: z.string(),
  expectedCashCents: z.int(),
  countedCashCents: z.int(),
  closingNote: z.string().nullable(),
});
export type Cierre = z.infer<typeof CierreSchema>;

export const CierreDetailSchema = TurnoSummarySchema.extend({
  voidedSales: z.array(VentaSummarySchema),
});
export type CierreDetail = z.infer<typeof CierreDetailSchema>;
