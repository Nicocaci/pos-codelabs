import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { CatalogoModule } from './catalogo/catalogo.module';
import { ComerciosModule } from './comercios/comercios.module';
import { ConfigModule } from './config/config.module';
import { FacturacionModule } from './facturacion/facturacion.module';
import { HealthModule } from './health/health.module';
import { PagosModule } from './pagos/pagos.module';
import { PrismaModule } from './prisma/prisma.module';
import { TenantModule } from './tenant/tenant.module';
import { UsuariosModule } from './usuarios/usuarios.module';
import { VentasModule } from './ventas/ventas.module';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    TenantModule,
    AuthModule,
    ComerciosModule,
    UsuariosModule,
    CatalogoModule,
    VentasModule,
    FacturacionModule,
    PagosModule,
    HealthModule,
  ],
})
export class AppModule {}
