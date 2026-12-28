import { describe, expect, it } from 'vitest';
import {
  MoneyError,
  addCents,
  centsToDecimal,
  formatARS,
  isCents,
  multiplyCents,
  percentOf,
  quantityToMilli,
  subtractCents,
  sumCents,
  toCents,
} from './money.js';

describe('centsToDecimal', () => {
  it.each([
    [123450, '1234.50'],
    [100, '1.00'],
    [5, '0.05'],
    [0, '0.00'],
    [-250, '-2.50'],
  ])('%s → %s', (cents, text) => {
    expect(centsToDecimal(cents)).toBe(text);
    expect(toCents(text)).toBe(cents);
  });

  it('rechaza fracciones de centavo', () => {
    expect(() => centsToDecimal(1.5)).toThrow(MoneyError);
  });
});

describe('toCents', () => {
  it.each([
    ['1.234,50', 123450],
    ['$ 1.234,5', 123450],
    ['1234,50', 123450],
    ['1234', 123400],
    ['1.234', 123400],
    ['1.234.567,89', 123456789],
    ['12.50', 1250],
    ['12.5', 1250],
    ['0,01', 1],
    [',5', 50],
    ['-150,25', -15025],
    ['  $\u00a0999  ', 99900],
  ])('"%s" → %i', (input, expected) => {
    expect(toCents(input)).toBe(expected);
  });

  it.each(['', 'abc', '1,234,5', '12,345', '1.23.4', '1.2345,00', '12.5.1'])(
    'rechaza "%s"',
    (input) => {
      expect(() => toCents(input)).toThrow(MoneyError);
    },
  );

  it('rechaza más de 2 decimales en vez de redondear', () => {
    expect(() => toCents('10,999')).toThrow(/máximo 2 decimales/);
  });
});

describe('formatARS', () => {
  it.each([
    [0, '$ 0,00'],
    [5, '$ 0,05'],
    [123450, '$ 1.234,50'],
    [123456789, '$ 1.234.567,89'],
    [-15025, '-$ 150,25'],
    [Number.MAX_SAFE_INTEGER, '$ 90.071.992.547.409,91'],
  ])('%i → "%s"', (cents, expected) => {
    expect(formatARS(cents)).toBe(expected);
  });

  it('rechaza importes no enteros', () => {
    expect(() => formatARS(10.5)).toThrow(MoneyError);
  });
});

describe('suma y resta', () => {
  it('suma enteros sin errores de punto flotante', () => {
    expect(addCents(10, 20)).toBe(30);
    expect(sumCents([1999, 1, 50000])).toBe(52000);
    expect(sumCents([])).toBe(0);
  });

  it('resta', () => {
    expect(subtractCents(1000, 1500)).toBe(-500);
  });

  it('rechaza valores que no son centavos', () => {
    expect(() => addCents(0.1, 0.2)).toThrow(MoneyError);
  });

  it('detecta desbordes', () => {
    expect(() => addCents(Number.MAX_SAFE_INTEGER, 1)).toThrow(/rango/);
  });
});

describe('multiplyCents', () => {
  it('multiplica por cantidades enteras', () => {
    expect(multiplyCents(150000, 3)).toBe(450000);
  });

  it('admite cantidades con hasta 3 decimales (venta por peso)', () => {
    // $ 4.999,99 el kilo × 0,250 kg = $ 1.249,9975 → $ 1.250,00
    expect(multiplyCents(499999, '0,250')).toBe(125000);
    expect(multiplyCents(1000, '1.5')).toBe(1500);
    expect(multiplyCents(333, 0.333)).toBe(111);
  });

  it('redondea los .5 alejándose del cero', () => {
    expect(multiplyCents(1, '0.5')).toBe(1);
    expect(multiplyCents(-1, '0.5')).toBe(-1);
    expect(multiplyCents(1, '0.499')).toBe(0);
  });

  it('rechaza más de 3 decimales en la cantidad', () => {
    expect(() => multiplyCents(100, '1,2345')).toThrow(/máximo 3 decimales/);
    expect(() => multiplyCents(100, 0.0001)).toThrow(/máximo 3 decimales/);
  });

  it('rechaza un precio que no es entero', () => {
    expect(() => multiplyCents(99.5, 1)).toThrow(MoneyError);
  });
});

describe('percentOf', () => {
  it('calcula porcentajes redondeando al centavo', () => {
    expect(percentOf(100000, 10)).toBe(10000);
    expect(percentOf(999, 12.5)).toBe(125); // 124,875 → 125
    expect(percentOf(100000, '21')).toBe(21000);
    expect(percentOf(100000, '12,34')).toBe(12340);
    expect(percentOf(100000, -5)).toBe(-5000);
  });

  it('rechaza más de 2 decimales de porcentaje', () => {
    expect(() => percentOf(100, 1.234)).toThrow(/máximo 2 decimales/);
  });
});

describe('quantityToMilli', () => {
  it('convierte cantidades a milésimas', () => {
    expect(quantityToMilli('1')).toBe(1000n);
    expect(quantityToMilli('0,250')).toBe(250n);
    expect(quantityToMilli(2.5)).toBe(2500n);
  });
});

describe('isCents', () => {
  it('distingue enteros seguros', () => {
    expect(isCents(100)).toBe(true);
    expect(isCents(1.5)).toBe(false);
    expect(isCents(Number.NaN)).toBe(false);
    expect(isCents('100')).toBe(false);
  });
});
