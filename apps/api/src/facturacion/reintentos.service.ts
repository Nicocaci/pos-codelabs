import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { TenantJobsService } from '../tenant/tenant-jobs.service';
import { EmisionService } from './emision.service';

const INTERVAL_MS = 30_000;
const MAX_PARALLEL = 5;

/** Retoma cada tanto lo que quedó pendiente: cortes de ARCA o reinicios de la api. */
@Injectable()
export class ReintentosService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReintentosService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly jobs: TenantJobsService,
    private readonly emision: EmisionService,
  ) {}

  onApplicationBootstrap(): void {
    // Los tests deciden cuándo reintentar.
    if (this.env.NODE_ENV !== 'test') this.schedule();
  }

  onModuleDestroy(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(): void {
    this.timer = setTimeout(() => {
      void this.runPending()
        .catch((error: unknown) => this.logger.error('Falló la búsqueda de pendientes', error))
        .finally(() => this.timer && this.schedule());
    }, INTERVAL_MS);
  }

  async runPending(): Promise<void> {
    const ids = await this.jobs.findComercioIds({
      comprobantes: { some: { status: 'PENDIENTE' } },
      datosFiscales: {
        isBlocked: false,
        OR: [{ retryAt: null }, { retryAt: { lte: new Date() } }],
      },
    });
    const work = async () => {
      for (let id = ids.pop(); id; id = ids.pop()) await this.emision.run(id);
    };
    await Promise.all(Array.from({ length: MAX_PARALLEL }, work));
  }
}
