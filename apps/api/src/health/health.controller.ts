import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import type { HealthResponse } from '@codelabs-pos/shared';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  async get(): Promise<HealthResponse> {
    const health = await this.healthService.check();
    if (health.status !== 'ok') throw new ServiceUnavailableException(health);
    return health;
  }
}
