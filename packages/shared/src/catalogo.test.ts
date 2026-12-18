import { describe, expect, it } from 'vitest';
import { changePriceByPercent, formatQuantity, milliToQuantity } from './money.js';
import { QuantitySchema } from './schemas/catalogo.js';
import { normalizeText } from './text.js';

describe('changePriceByPercent', () => {
  it.each([
    // precio, %, redondeo, esperado
    [100000, 10, null, 110000],
    [99999, 12.5, null, 112499],
    [123400, 10, 1000, 136000],
    [123400, 10, 10000, 140000],
    [12000, 5, 10000, 20000], // el más cercano ($ 100) bajaría el precio
    [10000, -10, 10000, 9000], // redondear daría $ 100 (no baja) o cero
    [100000, -10, 5000, 90000],
    [11000, -5, 10000, 10000],
  ])('%i con %d %% y redondeo %s → %i', (price, percent, roundTo, expected) => {
    expect(changePriceByPercent(price, percent, roundTo)).toBe(expected);
  });

  it('nunca invierte el sentido ni llega a cero', () => {
    for (let price = 100; price <= 30000; price += 137) {
      for (const roundTo of [1000, 5000, 10000]) {
        expect(changePriceByPercent(price, 3, roundTo)).toBeGreaterThan(price);
        const lower = changePriceByPercent(price, -3, roundTo);
        expect(lower).toBeLessThan(price);
        expect(lower).toBeGreaterThan(0);
      }
    }
  });
});

describe('cantidades', () => {
  it('convierte milésimas a texto', () => {
    expect([1500n, 0n, -250n, 12000n, 1n].map(milliToQuantity)).toEqual([
      '1.5',
      '0',
      '-0.25',
      '12',
      '0.001',
    ]);
    expect(formatQuantity('1.500')).toBe('1,5');
  });

  it('el esquema normaliza y rechaza valores inválidos', () => {
    expect(QuantitySchema.parse('2,50')).toBe('2.5');
    for (const value of ['', 'x', '1,2345', '99999999']) {
      expect(QuantitySchema.safeParse(value).success).toBe(false);
    }
  });
});

describe('normalizeText', () => {
  it('ignora acentos, mayúsculas y espacios', () => {
    expect(normalizeText('  Azúcar  ÑANDÚ ')).toBe('azucar nandu');
  });
});
