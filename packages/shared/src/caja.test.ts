import { describe, expect, it } from 'vitest';
import { startOfDay } from './dates.js';
import { CloseTurnoSchema, coinsTotal } from './schemas/caja.js';

describe('startOfDay', () => {
  it('el día empieza a la medianoche de Argentina', () => {
    expect(startOfDay('2026-12-18').toISOString()).toBe('2026-12-18T03:00:00.000Z');
  });

  it('corre días, también al cambiar de año', () => {
    expect(startOfDay('2026-12-31', 1).toISOString()).toBe('2027-01-01T03:00:00.000Z');
  });
});

describe('conteo de efectivo', () => {
  const turnoId = '00000000-0000-4000-8000-000000000001';
  const bills = [{ value: 20000, count: 2 }];

  it('lo que no son billetes queda como monedas', () => {
    expect(coinsTotal(4_000_150, [{ value: 20000, count: 2 }])).toBe(150);
  });

  it('el total no puede ser menor que los billetes', () => {
    const parse = (countedCashCents: number) =>
      CloseTurnoSchema.safeParse({ turnoId, countedCashCents, bills }).success;
    expect(parse(4_000_000)).toBe(true);
    expect(parse(3_999_999)).toBe(false);
  });
});
