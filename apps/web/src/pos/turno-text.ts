import { coinsTotal, formatARS, subtractCents, type Arqueo } from '@codelabs-pos/shared';

/** Diferencia entre lo contado y lo esperado, en palabras. */
export function differenceText(countedCents: number, expectedCents: number): string {
  const difference = subtractCents(countedCents, expectedCents);
  if (difference === 0) return 'La caja cierra justa.';
  return `${difference < 0 ? 'Faltan' : 'Sobran'} ${formatARS(Math.abs(difference))}`;
}

/** Renglones de un conteo: "2 x $ 10.000,00" y lo que suman. */
export function countLines({ countedCashCents, bills }: Arqueo) {
  if (!bills) return [];
  const coins = coinsTotal(countedCashCents, bills);
  return [
    ...bills.map(({ value, count }) => ({
      label: `${count} x ${formatARS(value * 100)}`,
      cents: value * 100 * count,
    })),
    ...(coins > 0 ? [{ label: 'Monedas y chicos', cents: coins }] : []),
  ];
}
