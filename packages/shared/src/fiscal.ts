import { assertCents, subtractCents, sumCents, type Cents } from './money.js';

/** Desde este total hay que identificar al consumidor final (RG ARCA 5866/2026). */
export const CUSTOMER_ID_LIMIT_CENTS: Cents = 10_000_000_00;

export interface IvaLine {
  /** Alícuota en centésimos de punto: 2100 = 21 %. */
  rate: number;
  netCents: Cents;
  ivaCents: Cents;
}

/** Reparte un importe según pesos, sin perder centavos y sin que ninguna parte supere su peso. */
function distribute(amount: Cents, weights: readonly Cents[]): Cents[] {
  const total = BigInt(sumCents(weights));
  if (total === 0n) return weights.map(() => 0);
  const shares = weights.map((weight, index) => {
    const product = BigInt(amount) * BigInt(weight);
    return { index, cents: Number(product / total), rest: product % total };
  });
  let left = subtractCents(amount, sumCents(shares.map(({ cents }) => cents)));
  for (const share of [...shares].sort((a, b) => Number(b.rest - a.rest))) {
    if (left === 0) break;
    share.cents += 1;
    left -= 1;
  }
  return shares.map(({ cents }) => cents);
}

/**
 * Separa el IVA contenido en una venta, por alícuota. El descuento general se reparte entre
 * las alícuotas según lo que pesa cada una. Neto más IVA da siempre el total exacto.
 */
export function splitIva(
  items: readonly { ivaRate: number; totalCents: Cents }[],
  discountCents: Cents,
): IvaLine[] {
  assertCents(discountCents);
  const rates = [...new Set(items.map(({ ivaRate }) => ivaRate))].sort((a, b) => a - b);
  const totals = rates.map((rate) =>
    sumCents(items.filter(({ ivaRate }) => ivaRate === rate).map(({ totalCents }) => totalCents)),
  );
  const discounts = distribute(discountCents, totals);
  return rates.flatMap((rate, index) => {
    const totalCents = subtractCents(totals[index] ?? 0, discounts[index] ?? 0);
    if (totalCents === 0) return [];
    const divisor = BigInt(10_000 + rate);
    const netCents = Number((BigInt(totalCents) * 20_000n + divisor) / (2n * divisor));
    return [{ rate, netCents, ivaCents: subtractCents(totalCents, netCents) }];
  });
}
