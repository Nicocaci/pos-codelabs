import { toCents } from '@codelabs-pos/shared';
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

const dateFormat = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'short',
  timeStyle: 'short',
  hourCycle: 'h23',
  timeZone: 'America/Argentina/Buenos_Aires',
});

export function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}
