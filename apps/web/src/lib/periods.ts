import { addDays, dayOf } from '@codelabs-pos/shared';

export const PERIOD_NAMES = {
  HOY: 'Hoy',
  AYER: 'Ayer',
  SEMANA: 'Últimos 7 días',
  MES: 'Este mes',
  FECHAS: 'Elegir fechas',
};
export type Period = keyof typeof PERIOD_NAMES;

/** Días de un período, en hora de Argentina. Las fechas a elección las pone el usuario. */
export function periodDays(period: Exclude<Period, 'FECHAS'>, now = new Date()) {
  const today = dayOf(now);
  switch (period) {
    case 'HOY':
      return { from: today, to: today };
    case 'AYER':
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case 'SEMANA':
      return { from: addDays(today, -6), to: today };
    case 'MES':
      return { from: `${today.slice(0, 8)}01`, to: today };
  }
}
