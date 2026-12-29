/** Zona horaria de los cierres y reportes por día. La base guarda UTC. */
export const TIME_ZONE = 'America/Argentina/Buenos_Aires';

const offsetFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  timeZoneName: 'longOffset',
});

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Día de un instante en Argentina: "2026-12-18". */
export function dayOf(date: Date): string {
  return dayFormat.format(date);
}

/** Primer instante de un día ("2026-12-18") en Argentina; `addDays` corre el día. */
export function startOfDay(day: string, addDays = 0): Date {
  const noon = new Date(`${day}T12:00:00Z`);
  noon.setUTCDate(noon.getUTCDate() + addDays);
  const name = offsetFormat.formatToParts(noon).find(({ type }) => type === 'timeZoneName');
  return new Date(`${noon.toISOString().slice(0, 10)}T00:00:00${name?.value.slice(3) || '+00:00'}`);
}

/** Corre un día del calendario: addDays("2026-12-31", 1) → "2027-01-01". */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Todos los días entre dos fechas, ambas incluidas. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}
