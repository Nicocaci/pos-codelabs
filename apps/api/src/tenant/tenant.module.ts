import { Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { TenantContext, TenantMiddleware } from './tenant-context';
import { TenantJobsService } from './tenant-jobs.service';
import { TenantPrismaService } from './tenant-prisma.service';

@Global()
@Module({
  providers: [TenantContext, TenantJobsService, TenantPrismaService],
  exports: [TenantContext, TenantJobsService, TenantPrismaService],
})
export class TenantModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TenantMiddleware).forRoutes('*path');
  }
}
