import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  dayOf,
  IssuerSchema,
  splitIva,
  sumCents,
  VOUCHER_TYPES,
  type Issuer,
  type IvaLine,
  type LetraComprobante,
} from '@codelabs-pos/shared';
import { Prisma, type Comprobante, type DatosFiscales } from '../generated/prisma/client';
import { TenantContext } from '../tenant/tenant-context';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { AccesosService } from './accesos.service';
import { ArcaError } from './arca/arca-error';
import {
  describe,
  findVoucher,
  getLastNumber,
  isTicketError,
  requestCae,
  type Authorization,
  type Serie,
} from './arca/wsfe';
import { toIsoDay } from './comprobantes.service';

const MINUTE = 60_000;
/** Cubre de sobra los pedidos de un comprobante. Si el servidor se cae, el permiso vence solo. */
const LOCK_MS = 5 * MINUTE;
/** ARCA pide esperar al menos 60 segundos antes de insistir. */
const MIN_RETRY_MS = MINUTE;
const MAX_RETRY_MS = 10 * MINUTE;
/** Para productos, la fecha puede ser hasta 5 días anterior al pedido. */
const MAX_DAYS_BACK = 5;
/** Si la respuesta del CAE se pierde, se consulta enseguida: ARCA suele haberlo dado igual. */
const RECHECK_MS = 1500;

/** El comprobante no se puede emitir tal como está: queda rechazado, con el motivo. */
class RejectedError extends Error {}
/** Otro proceso se hizo cargo de la emisión. */
class LockLostError extends Error {}

interface Draft extends Serie {
  letter: LetraComprobante;
  issuer: Issuer;
  ivaLines: IvaLine[];
  netCents: number;
  ivaCents: number;
  associated?: Serie & { number: number; issueDate: string };
}

const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const daysBetween = (from: string, to: string) =>
  (toDate(to).getTime() - toDate(from).getTime()) / 86_400_000;

/** Para el log: qué falló, sin datos del certificado ni del permiso de acceso. */
function describeFailure({ message, detail }: ArcaError): string {
  const { action, elapsedMs, code, cause } = detail;
  return [
    `ARCA: ${message}`,
    action && `pedido ${action}`,
    elapsedMs !== undefined && `${elapsedMs} ms`,
    code && `código ${code}`,
    cause instanceof Error && `causa: ${cause.message}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Serie de un comprobante que ya tiene número asignado. */
function serieOf({ kind, letter, salesPoint }: Comprobante): Serie {
  if (!letter || !salesPoint) throw new Error('El comprobante todavía no tiene numeración');
  return { salesPoint, voucherType: VOUCHER_TYPES[kind][letter] };
}

/**
 * Pide los CAE a ARCA, de a un comprobante por comercio. El número se guarda antes de cada
 * pedido: si la respuesta se pierde, primero se le pregunta a ARCA si ese número ya salió.
 */
@Injectable()
export class EmisionService implements OnModuleDestroy {
  private readonly logger = new Logger(EmisionService.name);
  private readonly running = new Map<string, { again: boolean; done: Promise<void> }>();

  constructor(
    private readonly tenant: TenantPrismaService,
    private readonly context: TenantContext,
    private readonly accesos: AccesosService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.running.values()].map(({ done }) => done));
  }

  /** Emite todo lo pendiente del comercio. No falla: los problemas quedan guardados. */
  run(comercioId: string): Promise<void> {
    const current = this.running.get(comercioId);
    if (current) {
      // Lo que se acaba de agregar puede no estar en la vuelta que está terminando.
      current.again = true;
      return current.done;
    }
    const state = { again: false, done: Promise.resolve() };
    this.running.set(comercioId, state);
    state.done = this.context
      .run(comercioId, async () => {
        try {
          do {
            state.again = false;
            await this.emitPending(comercioId);
          } while (state.again);
        } finally {
          this.running.delete(comercioId);
        }
      })
      .catch((error: unknown) => this.logger.error('Falló la emisión de comprobantes', error));
    return state.done;
  }

  private async emitPending(comercioId: string): Promise<void> {
    let lock = await this.acquireLock(comercioId);
    if (!lock) return;
    try {
      for (;;) {
        const datos = await this.tenant.db.datosFiscales.findFirstOrThrow();
        // Primero el que quedó sin confirmar: define qué número sigue.
        const next = await this.tenant.db.comprobante.findFirst({
          where: { status: 'PENDIENTE' },
          orderBy: [
            { number: { sort: 'asc', nulls: 'last' } },
            { createdAt: 'asc' },
            { id: 'asc' },
          ],
        });
        if (!next) return;
        lock = await this.extendLock(lock);
        await this.emit(datos, next);
        if (datos.problem) {
          await this.tenant.db.datosFiscales.updateMany({
            data: { problem: null, isBlocked: false, failures: 0, retryAt: null },
          });
        }
      }
    } catch (error) {
      if (!(error instanceof LockLostError)) await this.saveProblem(error);
    } finally {
      await this.tenant.db.datosFiscales.updateMany({
        where: { lockedUntil: lock },
        data: { lockedUntil: null },
      });
    }
  }

  // Permiso para emitir

  private async acquireLock(comercioId: string): Promise<Date | null> {
    const now = new Date();
    const lockedUntil = new Date(now.getTime() + LOCK_MS);
    const { count } = await this.tenant.db.datosFiscales.updateMany({
      where: {
        comercioId,
        isBlocked: false,
        AND: [
          { OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
          { OR: [{ retryAt: null }, { retryAt: { lte: now } }] },
        ],
      },
      data: { lockedUntil },
    });
    return count === 0 ? null : lockedUntil;
  }

  private async extendLock(lock: Date): Promise<Date> {
    const lockedUntil = new Date(Math.max(Date.now() + LOCK_MS, lock.getTime() + 1));
    const { count } = await this.tenant.db.datosFiscales.updateMany({
      where: { lockedUntil: lock },
      data: { lockedUntil },
    });
    if (count === 0) throw new LockLostError();
    return lockedUntil;
  }

  private async saveProblem(error: unknown): Promise<void> {
    const isArca = error instanceof ArcaError;
    if (isArca) this.logger.warn(describeFailure(error));
    else this.logger.error('Error inesperado al emitir', error);
    const isBlocked = isArca && error.kind === 'CONFIG';
    const { failures } = await this.tenant.db.datosFiscales.findFirstOrThrow();
    const wait = Math.max(
      Math.min(MIN_RETRY_MS * 2 ** Math.min(failures, 10), MAX_RETRY_MS),
      (isArca && error.detail.retryAfterMs) || 0,
    );
    await this.tenant.db.datosFiscales.updateMany({
      data: {
        problem: isArca ? error.message : 'No pudimos emitir los comprobantes.',
        isBlocked,
        failures: { increment: 1 },
        retryAt: isBlocked ? null : new Date(Date.now() + wait),
      },
    });
  }

  // Un comprobante

  private async emit(datos: DatosFiscales, comprobante: Comprobante): Promise<void> {
    try {
      let current = comprobante;
      if (current.number !== null) {
        if (await this.recover(current)) return;
        current = await this.release(current);
      }
      if (await this.cancelIfVoided(current)) return;
      const draft = await this.prepare(datos, current);
      // Si ARCA objeta número o fecha, se intenta una vez más con la fecha de hoy.
      for (const usesToday of [false, true]) {
        const issueDate = await this.chooseDate(current, draft, usesToday);
        const isDone = await this.request(datos, current, draft, issueDate).catch(
          async (error: unknown) => {
            if (await this.recheck(current.id, error)) return true;
            throw error;
          },
        );
        if (isDone) return;
        const pending = await this.tenant.db.comprobante.findUniqueOrThrow({
          where: { id: current.id },
        });
        // Puede ser un pedido anterior que ARCA terminó de procesar tarde.
        if (await this.recover(pending)) return;
        await this.release(pending);
      }
      throw new ArcaError('UNAVAILABLE', 'La numeración de ARCA no coincide con la nuestra.');
    } catch (error) {
      if (isTicketError(error)) await this.accesos.discardTicket(comprobante.environment);
      if (!(error instanceof RejectedError)) throw error;
      await this.reject(comprobante.id, error.message);
    }
  }

  /** Busca en ARCA el número que quedó sin confirmar. true: ya estaba autorizado. */
  private async recover(row: Comprobante): Promise<boolean> {
    if (row.number === null || !row.cuit || !row.issueDate) return false;
    const auth = await this.accesos.getAuth(row.comercioId, row.environment, row.cuit);
    const found = await findVoucher(auth, { ...serieOf(row), number: row.number });
    const isOwn =
      found !== null &&
      found.totalCents === row.totalCents &&
      found.docType === row.docType &&
      Number(found.docNumber) === Number(row.docNumber) &&
      found.issueDate === toIsoDay(row.issueDate);
    if (isOwn) await this.authorize(row.id, found);
    return isOwn;
  }

  /** El pedido del CAE quedó sin respuesta: a los segundos se pregunta si salió igual. */
  private async recheck(id: string, error: unknown): Promise<boolean> {
    if (!(error instanceof ArcaError) || error.kind !== 'UNAVAILABLE') return false;
    const row = await this.tenant.db.comprobante.findUniqueOrThrow({ where: { id } });
    if (row.status !== 'PENDIENTE' || row.number === null) return false;
    this.logger.warn(`${describeFailure(error)}. Se consulta si el CAE salió igual.`);
    await new Promise((resolve) => setTimeout(resolve, RECHECK_MS));
    // Si tampoco responde, queda para el reintento, que vuelve a consultar.
    return this.recover(row).catch(() => false);
  }

  /** ARCA no usó ese número: se libera para el próximo pedido. */
  private release({ id }: Comprobante): Promise<Comprobante> {
    return this.tenant.db.comprobante.update({ where: { id }, data: { number: null } });
  }

  private async cancelIfVoided(row: Comprobante): Promise<boolean> {
    const { ventaId, kind } = row;
    if (kind === 'FACTURA') {
      const venta = await this.tenant.db.venta.findUniqueOrThrow({ where: { id: ventaId } });
      if (venta.status !== 'ANULADA') return false;
    } else {
      const factura = await this.tenant.db.comprobante.findFirst({
        where: { ventaId, kind: 'FACTURA', status: { in: ['PENDIENTE', 'AUTORIZADO'] } },
      });
      if (factura) return false;
    }
    // La factura no llegó a salir, así que tampoco hace falta la nota de crédito.
    await this.tenant.db.comprobante.updateMany({
      where: { ventaId, status: { in: ['PENDIENTE', 'RECHAZADO'] } },
      data: { status: 'CANCELADO', error: null },
    });
    return true;
  }

  private async prepare(datos: DatosFiscales, row: Comprobante): Promise<Draft> {
    const sucursal = await this.tenant.db.sucursal.findUniqueOrThrow({
      where: { id: row.sucursalId },
    });
    const issuer = IssuerSchema.parse({
      ...datos,
      activityStart: toIsoDay(datos.activityStart),
      address: sucursal.address ?? sucursal.name,
    });
    if (row.kind === 'NOTA_CREDITO') {
      const factura = await this.tenant.db.comprobante.findFirst({
        where: { ventaId: row.ventaId, kind: 'FACTURA', status: 'AUTORIZADO' },
      });
      if (!factura?.number || !factura.letter || !factura.issueDate) {
        throw new RejectedError('La factura de esta venta todavía no está autorizada.');
      }
      if (factura.cuit !== datos.cuit) {
        throw new RejectedError('La factura se emitió con otro CUIT. Hacé la nota desde ARCA.');
      }
      const serie = serieOf(factura);
      return {
        salesPoint: serie.salesPoint,
        voucherType: VOUCHER_TYPES.NOTA_CREDITO[factura.letter],
        letter: factura.letter,
        issuer,
        ivaLines: (factura.ivaLines ?? []) as unknown as IvaLine[],
        netCents: factura.netCents ?? row.totalCents,
        ivaCents: factura.ivaCents ?? 0,
        associated: { ...serie, number: factura.number, issueDate: toIsoDay(factura.issueDate) },
      };
    }
    if (!sucursal.salesPoint) {
      throw new RejectedError(`Falta el punto de venta de la sucursal "${sucursal.name}".`);
    }
    const letter = datos.ivaCondition === 'RESPONSABLE_INSCRIPTO' ? 'B' : 'C';
    const base = {
      salesPoint: sucursal.salesPoint,
      voucherType: VOUCHER_TYPES.FACTURA[letter],
      letter,
      issuer,
    } as const;
    // El comprobante C no discrimina IVA: va todo como subtotal.
    if (letter === 'C') return { ...base, ivaLines: [], netCents: row.totalCents, ivaCents: 0 };
    const venta = await this.tenant.db.venta.findUniqueOrThrow({
      where: { id: row.ventaId },
      include: { items: true },
    });
    const ivaLines = splitIva(venta.items, venta.discountCents);
    return {
      ...base,
      ivaLines,
      netCents: sumCents(ivaLines.map(({ netCents }) => netCents)),
      ivaCents: sumCents(ivaLines.map(({ ivaCents }) => ivaCents)),
    };
  }

  /** La fecha de la venta, si ARCA todavía la admite. Nunca anterior al último comprobante. */
  private async chooseDate(
    row: Comprobante,
    { letter, salesPoint, issuer, associated }: Draft,
    usesToday: boolean,
  ): Promise<string> {
    const today = dayOf(new Date());
    const ownDay = dayOf(row.createdAt);
    if (usesToday || daysBetween(ownDay, today) > MAX_DAYS_BACK) return today;
    const { _max } = await this.tenant.db.comprobante.aggregate({
      where: {
        status: 'AUTORIZADO',
        environment: row.environment,
        kind: row.kind,
        cuit: issuer.cuit,
        letter,
        salesPoint,
      },
      _max: { issueDate: true },
    });
    const last = _max.issueDate ? toIsoDay(_max.issueDate) : ownDay;
    return [ownDay, last, associated?.issueDate ?? ownDay].sort().at(-1) ?? today;
  }

  /** Pide el CAE. false: ARCA objetó el número o la fecha. */
  private async request(
    { cuit }: DatosFiscales,
    row: Comprobante,
    draft: Draft,
    issueDate: string,
  ): Promise<boolean> {
    const { letter, salesPoint, voucherType, issuer, ivaLines, netCents, ivaCents } = draft;
    const auth = await this.accesos.getAuth(row.comercioId, row.environment, cuit);
    const number = (await getLastNumber(auth, { salesPoint, voucherType })) + 1;
    // Solo si sigue pendiente y sin número: la venta se puede anular en cualquier momento.
    const { count } = await this.tenant.db.comprobante.updateMany({
      where: { id: row.id, status: 'PENDIENTE', number: null },
      data: {
        number,
        cuit,
        letter,
        salesPoint,
        issueDate: toDate(issueDate),
        netCents,
        ivaCents,
        ivaLines: ivaLines as unknown as Prisma.InputJsonArray,
        issuer,
      },
    });
    if (count === 0) return true;
    try {
      const result = await requestCae(auth, {
        salesPoint,
        voucherType,
        number,
        issueDate,
        docType: row.docType,
        docNumber: row.docNumber,
        totalCents: row.totalCents,
        netCents,
        ivaCents,
        ivaLines,
        ...(draft.associated ? { associated: draft.associated } : {}),
      });
      if (result.isAuthorized) {
        await this.authorize(row.id, result);
        return true;
      }
      await this.tenant.db.comprobante.update({
        where: { id: row.id },
        data: { response: result.raw },
      });
      if (result.isWrongNumberOrDate) return false;
      throw new RejectedError(describe(result.messages));
    } catch (error) {
      // Con una negativa clara el número no se usó. Si no hubo respuesta, hay que averiguarlo.
      if (error instanceof ArcaError && error.kind === 'CONFIG') await this.release(row);
      throw error;
    }
  }

  private async authorize(id: string, { cae, caeExpiresAt, raw }: Authorization): Promise<void> {
    await this.tenant.db.comprobante.update({
      where: { id },
      data: {
        status: 'AUTORIZADO',
        cae,
        caeExpiresAt: toDate(caeExpiresAt),
        response: raw,
        error: null,
        authorizedAt: new Date(),
      },
    });
  }

  private async reject(id: string, error: string): Promise<void> {
    // Si la venta se anuló mientras tanto, ya está cancelado.
    await this.tenant.db.comprobante.updateMany({
      where: { id, status: 'PENDIENTE' },
      data: { status: 'RECHAZADO', number: null, error },
    });
  }
}
