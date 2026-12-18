import { describe, expect, it } from 'vitest';
import { CreateVentaSchema } from './schemas/ventas.js';
import { calculateSale, cashSuggestions, isDiscountAllowed, settlePayments } from './venta.js';

const line = (unitPriceCents: number, quantity = '1', percent = 0) => ({
  unitPriceCents,
  quantity,
  discount: percent ? ({ type: 'PERCENT', value: percent } as const) : null,
});

describe('calculateSale', () => {
  it('aplica descuentos por línea y después sobre el total', () => {
    const sale = calculateSale([line(150000, '2', 10), line(99999, '0.5')], {
      type: 'AMOUNT',
      value: 20000,
    });
    expect(sale.lines).toEqual([
      { grossCents: 300000, discountCents: 30000, totalCents: 270000 },
      { grossCents: 50000, discountCents: 0, totalCents: 50000 },
    ]);
    expect(sale).toMatchObject({ subtotalCents: 320000, discountCents: 20000, totalCents: 300000 });
  });

  it('un descuento fijo no deja el total en negativo', () => {
    expect(calculateSale([line(100)], { type: 'AMOUNT', value: 500 }).totalCents).toBe(0);
  });
});

describe('isDiscountAllowed', () => {
  const check = (lines: ReturnType<typeof line>[], percent: number) =>
    isDiscountAllowed(
      calculateSale(lines, percent ? { type: 'PERCENT', value: percent } : null),
      10,
    );
  it('controla cada línea y el acumulado', () => {
    expect(check([line(10000, '1', 10)], 0)).toBe(true);
    expect(check([line(10000)], 10)).toBe(true);
    expect(check([line(10000, '1', 10)], 10)).toBe(false);
    expect(check([line(100, '1', 50), line(1000000)], 0)).toBe(false);
  });
  it('no rechaza el tope exacto por los redondeos', () => {
    for (let price = 1; price < 200; price++) {
      expect(check([line(price, '1', 10), line(price + 4, '3', 10)], 0)).toBe(true);
      expect(check([line(price), line(price + 4, '3')], 10)).toBe(true);
    }
  });
});

describe('settlePayments', () => {
  it('da vuelto solo del efectivo', () => {
    expect(
      settlePayments(10000, [
        { method: 'QR', amountCents: 4000 },
        { method: 'EFECTIVO', amountCents: 10000 },
      ]),
    ).toEqual({
      payments: [
        { method: 'EFECTIVO', amountCents: 6000, receivedCents: 10000 },
        { method: 'QR', amountCents: 4000, receivedCents: 4000 },
      ],
      changeCents: 4000,
      missingCents: 0,
      isOverpaid: false,
    });
  });
  it('detecta lo que falta y lo que sobra', () => {
    expect(settlePayments(100, [{ method: 'EFECTIVO', amountCents: 40 }]).missingCents).toBe(60);
    expect(settlePayments(100, [{ method: 'QR', amountCents: 101 }]).isOverpaid).toBe(true);
    expect(
      settlePayments(100, [
        { method: 'QR', amountCents: 100 },
        { method: 'EFECTIVO', amountCents: 1 },
      ]).isOverpaid,
    ).toBe(true);
  });
});

it('sugiere importes redondos mayores al total', () => {
  expect(cashSuggestions(135000)).toEqual([200000, 500000, 1000000, 2000000]);
  expect(cashSuggestions(2000000)).toEqual([]);
});

it('la venta rechaza cantidades en cero, productos y medios repetidos', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const item = { productoId: id, quantity: '1', unitPriceCents: 1 };
  const pay = { method: 'EFECTIVO', amountCents: 1 };
  const base = { requestId: id, items: [item], payments: [pay] };
  expect(CreateVentaSchema.safeParse(base).success).toBe(true);
  for (const wrong of [
    { items: [] },
    { items: [item, item] },
    { items: [{ ...item, quantity: '0' }] },
    { items: [{ ...item, quantity: '-1' }] },
    { payments: [pay, pay] },
    { payments: [] },
  ]) {
    expect(CreateVentaSchema.safeParse({ ...base, ...wrong }).success).toBe(false);
  }
});
