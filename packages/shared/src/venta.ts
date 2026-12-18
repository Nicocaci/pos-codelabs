import {
  assertCents,
  multiplyCents,
  percentOf,
  subtractCents,
  sumCents,
  type Cents,
} from './money.js';
import type { Discount, MedioPago, PaymentInput } from './schemas/ventas.js';

/** Nunca supera el importe: así un descuento fijo no deja la línea en negativo. */
export function discountAmount(base: Cents, discount: Discount | null): Cents {
  if (!discount) return 0;
  const amount =
    discount.type === 'PERCENT'
      ? percentOf(base, discount.value)
      : (discount.value satisfies Cents);
  return Math.min(amount, base);
}

export interface SaleLine {
  unitPriceCents: Cents;
  quantity: string;
  discount: Discount | null;
}

export interface SaleTotals {
  lines: { grossCents: Cents; discountCents: Cents; totalCents: Cents }[];
  /** Suma de las líneas, ya con sus descuentos. */
  subtotalCents: Cents;
  discountCents: Cents;
  totalCents: Cents;
}

export function calculateSale(items: readonly SaleLine[], discount: Discount | null): SaleTotals {
  const lines = items.map((item) => {
    const grossCents = multiplyCents(item.unitPriceCents, item.quantity);
    const discountCents = discountAmount(grossCents, item.discount);
    return { grossCents, discountCents, totalCents: subtractCents(grossCents, discountCents) };
  });
  const subtotalCents = sumCents(lines.map((line) => line.totalCents));
  const discountCents = discountAmount(subtotalCents, discount);
  return {
    lines,
    subtotalCents,
    discountCents,
    totalCents: subtractCents(subtotalCents, discountCents),
  };
}

/**
 * Controla el tope de descuento: ni una línea ni la venta completa pueden superarlo.
 * Redondear línea por línea puede dar unos centavos más que redondear el total: se admite.
 */
export function isDiscountAllowed(sale: SaleTotals, maxPercent: number): boolean {
  const allowed = sale.lines.map((line) => percentOf(line.grossCents, maxPercent));
  if (sale.lines.some((line, index) => line.discountCents > (allowed[index] ?? 0))) return false;
  const grossCents = sumCents(sale.lines.map((line) => line.grossCents));
  const maxCents = Math.max(sumCents(allowed), percentOf(grossCents, maxPercent));
  return subtractCents(grossCents, sale.totalCents) <= maxCents;
}

export interface SettledPayment {
  method: MedioPago;
  /** Lo que entra por la venta, sin el vuelto. */
  amountCents: Cents;
  /** Lo que entregó el cliente. */
  receivedCents: Cents;
}

export interface Settlement {
  payments: SettledPayment[];
  changeCents: Cents;
  missingCents: Cents;
  /** true si los medios que no son efectivo superan el total: no se puede dar vuelto. */
  isOverpaid: boolean;
}

/** Reparte los pagos contra el total. Solo el efectivo admite vuelto. */
export function settlePayments(totalCents: Cents, payments: readonly PaymentInput[]): Settlement {
  assertCents(totalCents);
  const others = payments.filter((payment) => payment.method !== 'EFECTIVO');
  const cash = sumCents(
    payments.filter((payment) => payment.method === 'EFECTIVO').map((p) => p.amountCents),
  );
  const pending = subtractCents(totalCents, sumCents(others.map((p) => p.amountCents)));
  const cashNeeded = Math.max(pending, 0);
  const cashApplied = Math.min(cash, cashNeeded);
  const settled: SettledPayment[] = others.map(({ method, amountCents }) => ({
    method,
    amountCents,
    receivedCents: amountCents,
  }));
  if (cashApplied > 0) {
    settled.unshift({ method: 'EFECTIVO', amountCents: cashApplied, receivedCents: cash });
  }
  return {
    payments: settled,
    changeCents: subtractCents(cash, cashApplied),
    missingCents: subtractCents(cashNeeded, cashApplied),
    // Efectivo de más cuando ya no faltaba nada: es un error de carga.
    isOverpaid: pending < 0 || (cash > 0 && cashNeeded === 0),
  };
}

/** Importes redondos con los que se suele pagar: los próximos múltiplos de cada billete. */
export function cashSuggestions(totalCents: Cents): Cents[] {
  const bills = [1_000_00, 2_000_00, 5_000_00, 10_000_00, 20_000_00];
  const amounts = bills.map((bill) => Math.ceil(totalCents / bill) * bill);
  return [...new Set(amounts)]
    .filter((amount) => amount > totalCents)
    .sort((a, b) => a - b)
    .slice(0, 4);
}
