import { describe, expect, it } from 'vitest';
import { dayOf, IVA_RATES, splitIva, sumCents } from './index.js';

describe('splitIva', () => {
  it('separa el IVA contenido', () => {
    expect(splitIva([{ ivaRate: 2100, totalCents: 12100 }], 0)).toEqual([
      { rate: 2100, netCents: 10000, ivaCents: 2100 },
    ]);
    expect(splitIva([{ ivaRate: 0, totalCents: 500 }], 0)).toEqual([
      { rate: 0, netCents: 500, ivaCents: 0 },
    ]);
  });

  it('agrupa por alícuota y omite lo que quedó en cero', () => {
    const items = [
      { ivaRate: 2100, totalCents: 1000 },
      { ivaRate: 1050, totalCents: 0 },
      { ivaRate: 2100, totalCents: 210 },
    ];
    expect(splitIva(items, 0)).toEqual([{ rate: 2100, netCents: 1000, ivaCents: 210 }]);
  });

  it('con cualquier descuento da el total exacto y respeta la tolerancia de ARCA', () => {
    // Casos reproducibles: siempre la misma secuencia.
    let seed = 7;
    const next = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    for (let i = 0; i < 3000; i += 1) {
      const items = Array.from({ length: 1 + next(6) }, () => ({
        ivaRate: IVA_RATES[next(IVA_RATES.length)] ?? 0,
        totalCents: next(i % 3 === 0 ? 5 : 500_000),
      }));
      const subtotal = sumCents(items.map(({ totalCents }) => totalCents));
      const discount = next(subtotal + 1);
      const lines = splitIva(items, discount);
      const total = sumCents(lines.flatMap(({ netCents, ivaCents }) => [netCents, ivaCents]));
      expect(total).toBe(subtotal - discount);
      for (const { rate, netCents, ivaCents } of lines) {
        expect(netCents).toBeGreaterThan(0);
        expect(Math.abs((netCents * rate) / 10_000 - ivaCents)).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('dayOf', () => {
  it('usa el día de Argentina', () => {
    expect(dayOf(new Date('2026-12-19T02:59:59Z'))).toBe('2026-12-18');
    expect(dayOf(new Date('2026-12-19T03:00:00Z'))).toBe('2026-12-19');
  });
});
