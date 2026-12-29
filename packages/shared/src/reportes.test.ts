import { describe, expect, it } from 'vitest';
import { addDays, daysBetween } from './dates.js';
import { averageCents } from './money.js';
import { ReporteQuerySchema } from './schemas/reportes.js';

describe('Días de un período', () => {
  it('pasa de mes y de año, e incluye los dos extremos', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-30', '2027-01-01')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
    expect(daysBetween('2026-12-30', '2026-12-30')).toEqual(['2026-12-30']);
  });
});

describe('Período de un reporte', () => {
  const isValid = (from: string, to: string) => ReporteQuerySchema.safeParse({ from, to }).success;

  it('admite hasta un año, también bisiesto', () => {
    expect(isValid('2026-12-18', '2026-12-18')).toBe(true);
    expect(isValid('2028-01-01', '2028-12-31')).toBe(true);
    expect(isValid('2028-01-01', '2029-01-01')).toBe(false);
  });

  it('rechaza fechas al revés, inexistentes o fuera de rango', () => {
    expect(isValid('2026-12-18', '2026-12-17')).toBe(false);
    expect(isValid('2026-02-30', '2026-03-01')).toBe(false);
    expect(isValid('18/12/2026', '2026-12-18')).toBe(false);
    expect(isValid('9999-12-31', '9999-12-31')).toBe(false);
    expect(isValid('0001-01-01', '0001-01-01')).toBe(false);
  });
});

describe('averageCents', () => {
  it('redondea al centavo y sin ventas no hay promedio', () => {
    expect(averageCents(1000, 3)).toBe(333);
    expect(averageCents(1001, 2)).toBe(501);
    expect(averageCents(0, 0)).toBeNull();
  });
});
