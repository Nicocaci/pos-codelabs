import { Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { TenantContext, TenantMiddleware } from './tenant-context';
import { TenantPrismaService } from './tenant-prisma.service';

@Global()
@Module({
  providers: [TenantContext, TenantPrismaService],
  exports: [TenantContext, TenantPrismaService],
})
export class TenantModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TenantMiddleware).forRoutes('*path');
  }
}
