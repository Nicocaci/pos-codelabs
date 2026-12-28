import { describe, expect, it } from 'vitest';
import { MpLocationSchema, parseCoordinates } from './schemas/pagos.js';

describe('parseCoordinates', () => {
  it('lee lo que copia Google Maps', () => {
    const point = { latitude: -34.6037, longitude: -58.3816 };
    expect(parseCoordinates('-34.6037, -58.3816')).toEqual(point);
    expect(parseCoordinates(' (-34.6037,-58.3816) ')).toEqual(point);
    expect(parseCoordinates('-34.6037 -58.3816')).toEqual(point);
  });
  it('rechaza lo que no son dos números', () => {
    for (const text of ['', '-34.6', 'Corrientes 1234', '1, 2, 3', '-34,6037, -58,3816']) {
      expect(parseCoordinates(text)).toBeNull();
    }
  });
});

describe('MpLocationSchema', () => {
  const location = {
    street: 'Calle 7',
    number: '1000',
    state: 'Buenos Aires',
    city: 'La Plata',
    latitude: -34.9,
    longitude: -57.9,
  };
  it('acepta una dirección argentina y rechaza coordenadas de otro lado o invertidas', () => {
    expect(MpLocationSchema.safeParse(location).success).toBe(true);
    const swapped = { ...location, latitude: -57.9, longitude: -34.9 };
    expect(MpLocationSchema.safeParse(swapped).success).toBe(false);
    expect(MpLocationSchema.safeParse({ ...location, state: 'Bs. As.' }).success).toBe(false);
  });
});
