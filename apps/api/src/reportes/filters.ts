import { startOfDay, type ReporteQuery } from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { Prisma } from '../generated/prisma/client';

/** Las consultas de un reporte ven los mismos datos aunque se esté vendiendo a la vez. */
export const SNAPSHOT = {
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  timeout: 30_000,
} as const;

/** Sucursales que limitan el reporte: la elegida y, si el encargado tiene una asignada, la suya. */
export function sucursalFilters(session: ActiveSession, sucursalId?: string): string[] {
  return [session.currentUser.sucursalId, sucursalId].filter((id) => typeof id === 'string');
}

/** Condición sobre `ventas v`: comercio, período y sucursal. */
export function salesWhere(
  comercioId: string,
  session: ActiveSession,
  { from, to, sucursalId }: ReporteQuery,
): Prisma.Sql {
  return Prisma.join(
    [
      Prisma.sql`v.comercio_id = ${comercioId}::uuid`,
      Prisma.sql`v.created_at >= ${startOfDay(from)}`,
      Prisma.sql`v.created_at < ${startOfDay(to, 1)}`,
      ...sucursalFilters(session, sucursalId).map((id) => Prisma.sql`v.sucursal_id = ${id}::uuid`),
    ],
    ' AND ',
  );
}
