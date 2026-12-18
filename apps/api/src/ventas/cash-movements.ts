import type { CashMovement } from '@codelabs-pos/shared';
import type { Prisma } from '../generated/prisma/client';
import type { TenantTx } from '../tenant/tenant-prisma.service';

export const movementInclude = {
  usuario: true,
  voidedBy: { include: { usuario: true } },
} satisfies Prisma.MovimientoCajaInclude;
/** Ingresos y retiros: sin los movimientos de las ventas ni las anulaciones. */
export const manual = {
  type: { in: ['INGRESO', 'RETIRO'] },
} satisfies Prisma.MovimientoCajaWhereInput;

export function toMovement(
  row: Prisma.MovimientoCajaGetPayload<{ include: typeof movementInclude }>,
): CashMovement {
  return {
    id: row.id,
    type: row.type === 'RETIRO' ? 'RETIRO' : 'INGRESO',
    amountCents: Math.abs(Number(row.amountCents)),
    reason: row.reason ?? '',
    createdAt: row.createdAt.toISOString(),
    userName: row.usuario.name,
    voided: row.voidedBy && {
      at: row.voidedBy.createdAt.toISOString(),
      userName: row.voidedBy.usuario.name,
      reason: row.voidedBy.reason ?? '',
    },
  };
}

/** Ingresos y retiros de un turno, del más nuevo al más viejo. */
export async function listMovements(
  db: Pick<TenantTx, 'movimientoCaja'>,
  turnoId: string,
): Promise<CashMovement[]> {
  const rows = await db.movimientoCaja.findMany({
    where: { turnoId, ...manual },
    include: movementInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return rows.map(toMovement);
}
