import { addDays, dayOf, TIME_ZONE } from '@codelabs-pos/shared';

const dateTimeFormat = new Intl.DateTimeFormat('es-AR', {
  timeZone: TIME_ZONE,
  dateStyle: 'short',
  timeStyle: 'medium',
});

/** Fecha y hora en la zona horaria de Argentina (la base guarda UTC). */
export function formatDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}

const partOf = (day: string, options: Intl.DateTimeFormatOptions) => {
  const text = new Intl.DateTimeFormat('es-AR', { ...options, timeZone: 'UTC' }).format(
    new Date(`${day}T12:00:00Z`),
  );
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** "2026-12-30" → "Miércoles 30 de diciembre" */
export const longDay = (day: string) =>
  `${partOf(day, { weekday: 'long' })} ${partOf(day, { day: 'numeric', month: 'long' })}`;

/** "2026-12-30" → "Mié 30" */
export const shortDay = (day: string) =>
  `${partOf(day, { weekday: 'short' })} ${Number(day.slice(8))}`;

const timeFormat = new Intl.DateTimeFormat('es-AR', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** "hoy a las 08:02", "ayer a las 22:10" o "el 28/12 a las 22:10", en hora de Argentina. */
export function relativeMoment(iso: string, today = dayOf(new Date())): string {
  const day = dayOf(new Date(iso));
  const name =
    day === today
      ? 'hoy'
      : day === addDays(today, -1)
        ? 'ayer'
        : `el ${day.slice(8)}/${day.slice(5, 7)}`;
  return `${name} a las ${timeFormat.format(new Date(iso))}`;
}
