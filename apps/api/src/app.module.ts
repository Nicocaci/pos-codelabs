import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { ComerciosModule } from './comercios/comercios.module';
import { ConfigModule } from './config/config.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { TenantModule } from './tenant/tenant.module';
import { UsuariosModule } from './usuarios/usuarios.module';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    TenantModule,
    AuthModule,
    ComerciosModule,
    UsuariosModule,
    HealthModule,
  ],
})
export class AppModule {}
