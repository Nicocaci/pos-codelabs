import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { TenantJobsService } from '../tenant/tenant-jobs.service';
import { CobrosQrService } from './cobros-qr.service';

const INTERVAL_MS = 30_000;
const MAX_PARALLEL = 5;

/** Confirma los cobros que quedaron sin aviso: caja apagada, webhook caído o api reiniciada. */
@Injectable()
export class CobrosPendientesService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CobrosPendientesService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly jobs: TenantJobsService,
    private readonly cobros: CobrosQrService,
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
    const ids = await this.jobs.findComercioIds({ cobrosQr: { some: { status: 'PENDIENTE' } } });
    const work = async () => {
      for (let id = ids.pop(); id; id = ids.pop()) {
        // Un comercio con problemas no frena a los demás.
        await this.cobros
          .syncPending(id)
          .catch((error: unknown) => this.logger.error('Falló un cobro con QR', error));
      }
    };
    await Promise.all(Array.from({ length: MAX_PARALLEL }, work));
  }
}
