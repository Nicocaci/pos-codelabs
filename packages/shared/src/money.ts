/**
 * Utilidades de dinero. Todos los importes son enteros en centavos de peso (ARS).
 * Nunca se usan floats para calcular: los productos y porcentajes se hacen con BigInt
 * y se redondean al centavo (los .5 se alejan del cero).
 */

/** Importe en centavos de peso. Siempre un entero seguro (Number.isSafeInteger). */
export type Cents = number;

export const CURRENCY = 'ARS' as const;

/** Decimales admitidos en cantidades (para la futura venta por peso en kilos). */
export const QUANTITY_DECIMALS = 3;

/** Decimales admitidos en porcentajes (por ejemplo 12,5 %). */
export const PERCENT_DECIMALS = 2;

export class MoneyError extends Error {
  override name = 'MoneyError';
}

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);

export function isCents(value: unknown): value is Cents {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

export function assertCents(value: number, label = 'El importe'): asserts value is Cents {
  if (!isCents(value)) {
    throw new MoneyError(`${label} debe ser un entero en centavos (recibido: ${value})`);
  }
}

function toSafeCents(value: bigint): Cents {
  if (value > MAX_SAFE || value < MIN_SAFE) {
    throw new MoneyError('El importe excede el rango permitido');
  }
  return Number(value);
}

/** División entera redondeando al entero más cercano; los .5 se alejan del cero. */
function divRound(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n !== denominator < 0n;
  const num = numerator < 0n ? -numerator : numerator;
  const den = denominator < 0n ? -denominator : denominator;
  const quotient = (num * 2n + den) / (2n * den);
  return negative ? -quotient : quotient;
}

type DecimalSeparatorMode =
  /** Formato argentino: `.` separa miles y `,` separa decimales ("1.234,50"). */
  | 'money'
  /** `.` o `,` como separador decimal, sin separador de miles ("0.250" o "0,250"). */
  | 'decimal';

/**
 * Convierte un texto decimal a un entero escalado (por ejemplo "12,5" con escala 2 → 1250n).
 * Rechaza más decimales que la escala en lugar de redondear en silencio.
 */
function parseScaled(
  raw: string,
  scale: number,
  mode: DecimalSeparatorMode,
  label: string,
): bigint {
  let text = raw.replace(/[\s\u00a0$]/g, '');
  let negative = false;
  if (text.startsWith('-')) {
    negative = true;
    text = text.slice(1);
  }
  if (text === '') throw new MoneyError(`${label} está vacío`);

  let integerPart: string;
  let decimalPart = '';

  if (mode === 'money') {
    const commaParts = text.split(',');
    if (commaParts.length > 2) throw new MoneyError(`${label} no es válido: "${raw}"`);
    const [intRaw = '', decRaw] = commaParts;
    if (decRaw !== undefined) {
      integerPart = intRaw;
      decimalPart = decRaw;
    } else {
      const dotParts = intRaw.split('.');
      const last = dotParts[dotParts.length - 1] ?? '';
      // Sin coma: un único punto seguido de 1 o 2 dígitos se toma como decimal ("12.5").
      // En cualquier otro caso los puntos son separadores de miles ("1.234", "1.234.567").
      if (dotParts.length === 2 && last.length > 0 && last.length <= 2) {
        integerPart = dotParts[0] ?? '';
        decimalPart = last;
      } else {
        integerPart = intRaw;
      }
    }
    if (integerPart.includes('.')) {
      if (!/^\d{1,3}(\.\d{3})+$/.test(integerPart)) {
        throw new MoneyError(`${label} no es válido: "${raw}"`);
      }
      integerPart = integerPart.replace(/\./g, '');
    }
  } else {
    const parts = text.split(/[.,]/);
    if (parts.length > 2) throw new MoneyError(`${label} no es válido: "${raw}"`);
    integerPart = parts[0] ?? '';
    decimalPart = parts[1] ?? '';
  }

  if (integerPart === '') integerPart = '0';
  if (!/^\d+$/.test(integerPart) || (decimalPart !== '' && !/^\d+$/.test(decimalPart))) {
    throw new MoneyError(`${label} no es válido: "${raw}"`);
  }
  if (decimalPart.length > scale) {
    throw new MoneyError(`${label} admite como máximo ${scale} decimales: "${raw}"`);
  }

  const scaled = BigInt(integerPart + decimalPart.padEnd(scale, '0'));
  return negative ? -scaled : scaled;
}

function numberToScaled(value: number, scale: number, label: string): bigint {
  if (!Number.isFinite(value)) throw new MoneyError(`${label} no es un número válido`);
  const factor = 10 ** scale;
  const scaled = Math.round(value * factor);
  if (Math.abs(value * factor - scaled) > 1e-6) {
    throw new MoneyError(`${label} admite como máximo ${scale} decimales: ${value}`);
  }
  if (!Number.isSafeInteger(scaled)) throw new MoneyError(`${label} excede el rango permitido`);
  return BigInt(scaled);
}

/**
 * Convierte un importe escrito por el usuario a centavos.
 * Acepta formato argentino: "1.234,50", "$ 1.234,5", "1234,50", "1234". También "12.50".
 */
export function toCents(input: string): Cents {
  return toSafeCents(parseScaled(input, 2, 'money', 'El importe'));
}

/** Formatea centavos como pesos argentinos: 123450 → "$ 1.234,50". */
export function formatARS(cents: Cents): string {
  assertCents(cents);
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const centPart = abs % 100;
  const pesos = (abs - centPart) / 100;
  const pesosText = pesos.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}$ ${pesosText},${centPart.toString().padStart(2, '0')}`;
}

/** Importe con punto decimal y dos decimales, como lo piden otros sistemas: 123450 → "1234.50". */
export function centsToDecimal(cents: Cents): string {
  assertCents(cents);
  const abs = Math.abs(cents).toString().padStart(3, '0');
  return `${cents < 0 ? '-' : ''}${abs.slice(0, -2)}.${abs.slice(-2)}`;
}

export function addCents(...values: Cents[]): Cents {
  return sumCents(values);
}

export function subtractCents(minuend: Cents, subtrahend: Cents): Cents {
  assertCents(minuend);
  assertCents(subtrahend);
  return toSafeCents(BigInt(minuend) - BigInt(subtrahend));
}

export function sumCents(values: readonly Cents[]): Cents {
  let total = 0n;
  for (const value of values) {
    assertCents(value);
    total += BigInt(value);
  }
  return toSafeCents(total);
}

/**
 * Convierte una cantidad (hasta 3 decimales) a milésimas: "1,5" → 1500n.
 * Acepta `.` o `,` como separador decimal. Sirve para cantidades que vienen de Prisma.Decimal
 * (como texto) o del input del POS.
 */
export function quantityToMilli(quantity: string | number): bigint {
  return typeof quantity === 'number'
    ? numberToScaled(quantity, QUANTITY_DECIMALS, 'La cantidad')
    : parseScaled(quantity, QUANTITY_DECIMALS, 'decimal', 'La cantidad');
}

/** Promedio redondeado al centavo, o null si no hay nada para promediar. */
export function averageCents(total: Cents, count: number): Cents | null {
  assertCents(total);
  return count === 0 ? null : toSafeCents(divRound(BigInt(total), BigInt(count)));
}

/** Precio unitario × cantidad (hasta 3 decimales), redondeado al centavo. */
export function multiplyCents(unitCents: Cents, quantity: string | number): Cents {
  assertCents(unitCents, 'El precio unitario');
  const milli = quantityToMilli(quantity);
  return toSafeCents(divRound(BigInt(unitCents) * milli, 1000n));
}

/** Porcentaje de un importe (hasta 2 decimales de porcentaje), redondeado al centavo. */
export function percentOf(cents: Cents, percent: string | number): Cents {
  assertCents(cents);
  const basisPoints =
    typeof percent === 'number'
      ? numberToScaled(percent, PERCENT_DECIMALS, 'El porcentaje')
      : parseScaled(percent, PERCENT_DECIMALS, 'decimal', 'El porcentaje');
  return toSafeCents(divRound(BigInt(cents) * basisPoints, 10_000n));
}

/** Convierte milésimas a texto canónico, apto para un Decimal: 1500n → "1.5". */
export function milliToQuantity(milli: bigint): string {
  const abs = milli < 0n ? -milli : milli;
  const decimals = (abs % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return `${milli < 0n ? '-' : ''}${abs / 1000n}${decimals ? `.${decimals}` : ''}`;
}

/** Muestra una cantidad con coma decimal: "1.5" → "1,5". */
export function formatQuantity(quantity: string | number): string {
  return milliToQuantity(quantityToMilli(quantity)).replace('.', ',');
}

function roundToMultiple(cents: bigint, multiple: bigint, mode: 'nearest' | 'up' | 'down'): bigint {
  if (mode === 'nearest') return divRound(cents, multiple) * multiple;
  const floor = (cents / multiple) * multiple;
  return mode === 'down' || floor === cents ? floor : floor + multiple;
}

/**
 * Aplica un aumento (o una baja, si es negativo) y redondea al múltiplo pedido.
 * El redondeo nunca invierte el sentido: un aumento no baja el precio ni una baja lo sube.
 */
export function changePriceByPercent(
  priceCents: Cents,
  percent: number,
  roundToCents: Cents | null,
): Cents {
  const raw = BigInt(addCents(priceCents, percentOf(priceCents, percent)));
  if (roundToCents === null || raw === BigInt(priceCents)) return toSafeCents(raw);

  const multiple = BigInt(roundToCents);
  const nearest = roundToMultiple(raw, multiple, 'nearest');
  if (percent > 0) {
    return toSafeCents(
      nearest > BigInt(priceCents) ? nearest : roundToMultiple(raw, multiple, 'up'),
    );
  }
  const lower = nearest < BigInt(priceCents) ? nearest : roundToMultiple(raw, multiple, 'down');
  // Con precios chicos el redondeo daría cero: se deja el valor sin redondear.
  return toSafeCents(lower > 0n ? lower : raw);
}
