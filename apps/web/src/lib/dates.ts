export const TIME_ZONE = 'America/Argentina/Buenos_Aires';

const dateTimeFormat = new Intl.DateTimeFormat('es-AR', {
  timeZone: TIME_ZONE,
  dateStyle: 'short',
  timeStyle: 'medium',
});

/** Fecha y hora en la zona horaria de Argentina (la base guarda UTC). */
export function formatDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}
