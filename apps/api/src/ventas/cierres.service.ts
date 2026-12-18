import { Injectable, NotFoundException } from '@nestjs/common';
import { startOfDay, type Cierre, type CierreDetail, type CierreQuery } from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { TurnosService } from './turnos.service';
import { summaryInclude, toSummary } from './ventas.service';

const PAGE_SIZE = 50;

/** Un encargado con sucursal asignada solo ve los cierres de la suya. */
const ownSucursal = ({ currentUser }: ActiveSession) =>
  currentUser.sucursalId ? { sucursalId: currentUser.sucursalId } : {};

@Injectable()
export class CierresService {
  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly turnos: TurnosService,
  ) {}

  /** Turnos cerrados, del más nuevo al más viejo. Cuenta el día en que cerraron. */
  async list(
    session: ActiveSession,
    { from, to, sucursalId, cajaId, after }: CierreQuery,
  ): Promise<Cierre[]> {
    const { comercioId } = session;
    const rows = await this.tenant.db.turnoCaja.findMany({
      where: {
        AND: [ownSucursal(session), sucursalId ? { sucursalId } : {}, cajaId ? { cajaId } : {}],
        closedAt: {
          not: null,
          ...(from ? { gte: startOfDay(from) } : {}),
          ...(to ? { lt: startOfDay(to, 1) } : {}),
        },
      },
      include: { caja: true, sucursal: true, closedBy: true },
      orderBy: [{ closedAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE,
      ...(after ? { cursor: { comercioId_id: { comercioId, id: after } }, skip: 1 } : {}),
    });
    return rows.flatMap((row) =>
      row.closedAt
        ? [
            {
              id: row.id,
              sucursalName: row.sucursal.name,
              cajaName: row.caja.name,
              openedAt: row.openedAt.toISOString(),
              closedAt: row.closedAt.toISOString(),
              closedByName: row.closedBy?.name ?? '',
              expectedCashCents: Number(row.expectedCashCents),
              countedCashCents: Number(row.countedCashCents),
              closingNote: row.closingNote,
            },
          ]
        : [],
    );
  }

  async get(session: ActiveSession, id: string): Promise<CierreDetail> {
    const turno = await this.tenant.db.turnoCaja.findFirst({
      where: { AND: [ownSucursal(session)], id, closedAt: { not: null } },
      select: { id: true },
    });
    if (!turno) throw new NotFoundException('No encontramos ese cierre.');
    const voided = await this.tenant.db.venta.findMany({
      where: { turnoId: id, status: 'ANULADA' },
      include: summaryInclude,
      orderBy: { number: 'desc' },
    });
    return {
      ...(await this.turnos.summarize(this.tenant.db, session, id)),
      voidedSales: voided.map(toSummary),
    };
  }
}
