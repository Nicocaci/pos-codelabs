import { formatARS, TIME_ZONE, toCents } from '@codelabs-pos/shared';
import type { FormEvent } from 'react';

/** Lee los campos de texto de un formulario y evita el envío del navegador. */
export function readForm(event: FormEvent<HTMLFormElement>): (name: string) => string {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  return (name) => {
    const value = data.get(name);
    return typeof value === 'string' ? value.trim() : '';
  };
}

/** Importe escrito por el usuario → centavos, con un error que nombra el campo. */
export function parseMoney(text: string, label: string): number {
  try {
    return toCents(text);
  } catch {
    throw new Error(`${label}: ingresá un importe válido, por ejemplo 1500 o 1500,50.`);
  }
}

/** Centavos → texto para editar: 150050 → "1500,50". */
export function centsToInput(cents: number): string {
  const decimals = cents % 100;
  return `${Math.trunc(cents / 100)}${decimals ? `,${String(decimals).padStart(2, '0')}` : ''}`;
}

/** Sin los centavos cuando son cero: 18414000 → "$ 184.140". */
export const formatPesos = (cents: number) => formatARS(cents).replace(/,00$/, '');

/** plural(2, 'venta', 'ventas') → "2 ventas" */
export const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** "2026-12-19" → "19/12/2026" */
export function formatDay(day: string): string {
  return day.split('-').reverse().join('/');
}

const dateFormat = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'short',
  timeStyle: 'short',
  hourCycle: 'h23',
  timeZone: TIME_ZONE,
});

export function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

/** "8 rubros · 1 desactivado" */
export function countText(
  items: { isActive: boolean }[] | undefined,
  [one, many]: [string, string],
  [inactive, inactives]: [string, string],
): string | undefined {
  if (!items) return undefined;
  const off = items.filter(({ isActive }) => !isActive).length;
  const text = plural(items.length, one, many);
  return off > 0 ? `${text} · ${plural(off, inactive, inactives)}` : text;
}
