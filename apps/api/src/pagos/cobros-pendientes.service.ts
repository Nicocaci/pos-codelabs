import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import type { Prisma } from '../generated/prisma/client';
import { TenantContext } from '../tenant/tenant-context';
import { TenantJobsService } from '../tenant/tenant-jobs.service';
import { CobrosQrService } from './cobros-qr.service';
import { CuentasService } from './cuentas.service';
import { DevolucionesService } from './devoluciones.service';
import { describeMpError, MpError } from './mercado-pago/mp-error';

const INTERVAL_MS = 30_000;
const MAX_PARALLEL = 5;
/** Si Mercado Pago rechaza crear una caja, no se insiste cada 30 segundos. */
const SETUP_RETRY_MS = 10 * 60_000;

/**
 * Lo que avanza sin que nadie lo mire: cobros sin aviso (caja apagada, webhook caído o api
 * reiniciada), devoluciones pedidas, cajas nuevas y renovación de la conexión.
 */
@Injectable()
export class CobrosPendientesService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CobrosPendientesService.name);
  private timer: NodeJS.Timeout | undefined;
  private readonly setupRetryAt = new Map<string, number>();

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly jobs: TenantJobsService,
    private readonly context: TenantContext,
    private readonly cobros: CobrosQrService,
    private readonly cuentas: CuentasService,
    private readonly devoluciones: DevolucionesService,
  ) {}

  onApplicationBootstrap(): void {
    // Los tests deciden cuándo consultar.
    if (this.env.NODE_ENV !== 'test') this.schedule();
  }

  onModuleDestroy(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(): void {
    this.timer = setTimeout(() => {
      void this.runPending()
        .catch((error: unknown) => this.logger.error('Falló la búsqueda de cobros', error))
        .finally(() => this.timer && this.schedule());
    }, INTERVAL_MS);
  }

  async runPending(): Promise<void> {
    await this.forEach({ cobrosQr: { some: { status: 'PENDIENTE' } } }, (id) =>
      this.cobros.syncPending(id),
    );
    await this.forEach({ cobrosQr: { some: { refundStatus: 'PENDIENTE' } } }, () =>
      this.devoluciones.runPending(),
    );
    await this.forEach({ cuentaMercadoPago: { renewAt: { lte: new Date() } } }, (id) =>
      this.cuentas.renew(id),
    );
    await this.forEach(
      {
        cuentaMercadoPago: { accessToken: { not: null } },
        cajas: {
          some: {
            isActive: true,
            mpPosId: null,
            sucursal: { isActive: true, mpStoreId: { not: null } },
          },
        },
      },
      async (id) => {
        if ((this.setupRetryAt.get(id) ?? 0) > Date.now()) return;
        this.setupRetryAt.set(id, Date.now() + SETUP_RETRY_MS);
        await this.cuentas.createMissing();
        this.setupRetryAt.delete(id);
      },
    );
  }

  /** Un comercio con problemas no frena a los demás. */
  private async forEach(
    where: Prisma.ComercioWhereInput,
    action: (comercioId: string) => Promise<void>,
  ): Promise<void> {
    const ids = await this.jobs.findComercioIds(where);
    const work = async () => {
      for (let id = ids.pop(); id; id = ids.pop()) {
        const comercioId = id;
        await this.context
          .run(comercioId, () => action(comercioId))
          .catch((error: unknown) => {
            if (error instanceof MpError) this.logger.warn(describeMpError(error));
            else this.logger.error('Falló una tarea de Mercado Pago', error);
          });
      }
    };
    await Promise.all(Array.from({ length: MAX_PARALLEL }, work));
  }
}
