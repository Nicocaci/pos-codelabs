import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CUSTOMER_ID_LIMIT_CENTS,
  formatVoucherNumber,
  IssuerSchema,
  type Comprobante,
  type ComprobanteQuery,
  type ComprobanteRow,
  type Customer,
  type ResumenComprobantes,
  type RetryComprobante,
} from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import type { Comprobante as Row, Prisma } from '../generated/prisma/client';
import { TenantPrismaService, type TenantTx } from '../tenant/tenant-prisma.service';
import { createQrUrl } from './arca/qr';

const PAGE_SIZE = 50;

/** Códigos de documento de ARCA. */
const DOC_TYPES = { CUIT: 80, CUIL: 86, DNI: 96 } as const satisfies Record<
  Customer['type'],
  number
>;
const DOC_NAMES = new Map<number, string>(
  Object.entries(DOC_TYPES).map(([name, code]) => [code, name]),
);

const toDocument = (customer: Customer | null) =>
  customer ? { docType: DOC_TYPES[customer.type], docNumber: customer.number } : {};

function toCustomer({ docType, docNumber }: Row): Comprobante['customer'] {
  const type = DOC_NAMES.get(docType);
  return type ? { type, number: docNumber } : null;
}

export const toIsoDay = (date: Date) => date.toISOString().slice(0, 10);

function toAuthorization(row: Row): Comprobante['authorization'] {
  const { status, letter, salesPoint, number, issueDate, ivaCents, cae, caeExpiresAt } = row;
  if (status !== 'AUTORIZADO') return null;
  if (!letter || !salesPoint || !number || !issueDate || !cae || !caeExpiresAt) {
    throw new Error(`El comprobante autorizado ${row.id} está incompleto`);
  }
  const base = {
    letter,
    salesPoint,
    number,
    issueDate: toIsoDay(issueDate),
    cae,
    issuer: IssuerSchema.parse(row.issuer),
  };
  return {
    ...base,
    ivaCents: ivaCents ?? 0,
    caeExpiresAt: toIsoDay(caeExpiresAt),
    qrUrl: createQrUrl({ ...row, ...base }),
  };
}

/** Dónde se hizo la venta. Una sesión también sirve. */
type SaleOrigin = Pick<ActiveSession, 'comercioId' | 'sucursalId'> & {
  sucursal: { salesPoint: number | null };
};

/** Un encargado con sucursal asignada solo ve los comprobantes de la suya. */
const ownSucursal = ({ currentUser }: ActiveSession) =>
  currentUser.sucursalId ? { sucursalId: currentUser.sucursalId } : {};

@Injectable()
export class ComprobantesService {
  constructor(private readonly tenant: TenantPrismaService) {}

  /** Ambiente en el que se facturan las ventas de la sucursal, o null si no se facturan. */
  private async findEnvironment(
    db: Pick<TenantTx, 'datosFiscales'>,
    { sucursal }: Pick<SaleOrigin, 'sucursal'>,
  ) {
    if (sucursal.salesPoint === null) return null;
    const datos = await db.datosFiscales.findFirst({ where: { isEnabled: true } });
    return datos?.environment ?? null;
  }

  async isInvoicing(session: ActiveSession): Promise<boolean> {
    return (await this.findEnvironment(this.tenant.db, session)) !== null;
  }

  /** Antes de cobrar: si la venta se factura y es de importe alto, exige el documento. */
  async checkCustomer(
    db: Pick<TenantTx, 'datosFiscales'>,
    origin: SaleOrigin,
    totalCents: number,
    customer: Customer | null,
  ): Promise<void> {
    if (totalCents < CUSTOMER_ID_LIMIT_CENTS || customer) return;
    if (await this.findEnvironment(db, origin)) {
      throw new ConflictException(
        'Por el importe de esta venta hay que cargar el documento del cliente.',
      );
    }
  }

  /** Deja la factura pendiente en la misma transacción que la venta: nunca falta una. */
  async createForVenta(
    tx: TenantTx,
    origin: SaleOrigin,
    { ventaId, totalCents }: { ventaId: string; totalCents: number },
    customer: Customer | null,
  ): Promise<void> {
    const environment = await this.findEnvironment(tx, origin);
    if (!environment) return;
    const { comercioId, sucursalId } = origin;
    await tx.comprobante.create({
      data: {
        comercioId,
        sucursalId,
        ventaId,
        kind: 'FACTURA',
        environment,
        totalCents,
        ...toDocument(customer),
      },
    });
  }

  /** Al anular una venta: cancela la factura si todavía no se pidió, o crea la nota de crédito. */
  async voidForVenta(tx: TenantTx, ventaId: string): Promise<void> {
    // Con número asignado puede haber salido aunque no sepamos: en ese caso va nota de crédito.
    await tx.comprobante.updateMany({
      where: {
        ventaId,
        kind: 'FACTURA',
        OR: [{ status: 'RECHAZADO' }, { status: 'PENDIENTE', number: null }],
      },
      data: { status: 'CANCELADO' },
    });
    const factura = await tx.comprobante.findFirst({
      where: { ventaId, kind: 'FACTURA', status: { not: 'CANCELADO' } },
    });
    if (!factura) return;
    const { comercioId, sucursalId, environment, totalCents, docType, docNumber } = factura;
    await tx.comprobante.create({
      data: {
        comercioId,
        sucursalId,
        ventaId,
        kind: 'NOTA_CREDITO',
        environment,
        totalCents,
        docType,
        docNumber,
      },
    });
  }

  async findForVenta(
    ventaId: string,
  ): Promise<{ factura: Comprobante | null; notaCredito: Comprobante | null }> {
    const rows = await this.tenant.db.comprobante.findMany({ where: { ventaId } });
    const isWaiting = rows.some(({ status }) => status === 'PENDIENTE');
    const isDelayed = isWaiting && (await this.isDelayed());
    const find = (kind: Row['kind']): Comprobante | null => {
      const row = rows.find((item) => item.kind === kind);
      return row
        ? {
            id: row.id,
            kind,
            status: row.status,
            isTest: row.environment === 'HOMOLOGACION',
            customer: toCustomer(row),
            authorization: toAuthorization(row),
            isDelayed: isDelayed && row.status === 'PENDIENTE',
            error: row.error,
          }
        : null;
    };
    return { factura: find('FACTURA'), notaCredito: find('NOTA_CREDITO') };
  }

  private async isDelayed(): Promise<boolean> {
    const delayed = await this.tenant.db.datosFiscales.findFirst({
      where: { OR: [{ isBlocked: true }, { retryAt: { gt: new Date() } }] },
      select: { id: true },
    });
    return delayed !== null;
  }

  async list(
    session: ActiveSession,
    { filter, after }: ComprobanteQuery,
  ): Promise<ComprobanteRow[]> {
    const { comercioId } = session;
    const rows = await this.tenant.db.comprobante.findMany({
      where: {
        ...ownSucursal(session),
        ...(filter === 'SIN_EMITIR' ? { status: { in: ['PENDIENTE', 'RECHAZADO'] } } : {}),
      },
      include: {
        sucursal: { select: { name: true } },
        venta: { select: { number: true } },
      } satisfies Prisma.ComprobanteInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE_SIZE,
      ...(after ? { cursor: { comercioId_id: { comercioId, id: after } }, skip: 1 } : {}),
    });
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      status: row.status,
      isTest: row.environment === 'HOMOLOGACION',
      customer: toCustomer(row),
      error: row.error,
      createdAt: row.createdAt.toISOString(),
      sucursalName: row.sucursal.name,
      ventaId: row.ventaId,
      ventaNumber: row.venta.number,
      totalCents: row.totalCents,
      number:
        row.status === 'AUTORIZADO' && row.letter && row.salesPoint && row.number
          ? `${row.letter} ${formatVoucherNumber(row.salesPoint, row.number)}`
          : null,
      cae: row.cae,
    }));
  }

  async summary(session: ActiveSession): Promise<ResumenComprobantes> {
    const own = ownSucursal(session);
    const pending = await this.tenant.db.comprobante.aggregate({
      where: { ...own, status: 'PENDIENTE' },
      _count: true,
      _min: { createdAt: true },
    });
    const rejectedCount = await this.tenant.db.comprobante.count({
      where: { ...own, status: 'RECHAZADO' },
    });
    const datos = await this.tenant.db.datosFiscales.findFirst();
    return {
      pendingCount: pending._count,
      oldestPendingAt: pending._min.createdAt?.toISOString() ?? null,
      rejectedCount,
      problem: datos?.problem ? { message: datos.problem, isBlocked: datos.isBlocked } : null,
    };
  }

  /** Vuelve a poner en la fila uno rechazado, con los datos fiscales actuales. */
  async retry(session: ActiveSession, id: string, { customer }: RetryComprobante): Promise<void> {
    const where = { ...ownSucursal(session), id };
    if (!(await this.tenant.db.comprobante.findFirst({ where }))) {
      throw new NotFoundException('No encontramos ese comprobante.');
    }
    const { count } = await this.tenant.db.comprobante.updateMany({
      where: { ...where, status: 'RECHAZADO' },
      data: { status: 'PENDIENTE', error: null, ...toDocument(customer ?? null) },
    });
    if (count === 0) throw new ConflictException('Ese comprobante no está rechazado.');
  }
}
