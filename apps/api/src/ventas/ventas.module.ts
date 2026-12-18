import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogoModule } from '../catalogo/catalogo.module';
import { CajasService } from './cajas.service';
import { TurnosService } from './turnos.service';
import { VentasController } from './ventas.controller';
import { VentasService } from './ventas.service';

@Module({
  imports: [AuthModule, CatalogoModule],
  controllers: [VentasController],
  providers: [CajasService, TurnosService, VentasService],
})
export class VentasModule {}
