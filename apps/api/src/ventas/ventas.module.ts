import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogoModule } from '../catalogo/catalogo.module';
import { FacturacionModule } from '../facturacion/facturacion.module';
import { MercadoPagoModule } from '../pagos/mercado-pago.module';
import { CajasService } from './cajas.service';
import { CierresService } from './cierres.service';
import { MovimientosService } from './movimientos.service';
import { TurnosController } from './turnos.controller';
import { TurnosService } from './turnos.service';
import { VentasController } from './ventas.controller';
import { VentasService } from './ventas.service';

@Module({
  imports: [AuthModule, CatalogoModule, FacturacionModule, MercadoPagoModule],
  controllers: [TurnosController, VentasController],
  providers: [CajasService, CierresService, MovimientosService, TurnosService, VentasService],
  exports: [CajasService, TurnosService, VentasService],
})
export class VentasModule {}
