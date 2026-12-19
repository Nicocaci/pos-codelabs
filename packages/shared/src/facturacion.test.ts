import { describe, expect, it } from 'vitest';
import { CuitSchema, formatCuit, isValidCuit } from './index.js';

describe('CUIT', () => {
  it('acepta números válidos, con o sin guiones', () => {
    // 33693450239 es el CUIT de ARCA.
    expect(isValidCuit('33693450239')).toBe(true);
    expect(CuitSchema.parse('20-12345678-6')).toBe('20123456786');
    expect(formatCuit('20123456786')).toBe('20-12345678-6');
  });

  it('rechaza el dígito verificador equivocado y los largos incorrectos', () => {
    for (const value of ['20123456785', '2012345678', '', 'abc']) {
      expect(CuitSchema.safeParse(value).success).toBe(false);
    }
  });
});
