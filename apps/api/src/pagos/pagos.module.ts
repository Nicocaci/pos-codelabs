import { Module } from '@nestjs/common';
import { FacturacionModule } from '../facturacion/facturacion.module';
import { VentasModule } from '../ventas/ventas.module';
import { CobrosPendientesService } from './cobros-pendientes.service';
import { CobrosQrService } from './cobros-qr.service';
import { ConexionController } from './conexion.controller';
import { ConexionService, ML_API_URL, mlApiUrl } from './conexion.service';
import { MercadoPagoModule } from './mercado-pago.module';
import { PagosController } from './pagos.controller';
import { ParaResolverService } from './para-resolver.service';

@Module({
  imports: [FacturacionModule, MercadoPagoModule, VentasModule],
  controllers: [ConexionController, PagosController],
  providers: [
    CobrosPendientesService,
    CobrosQrService,
    ConexionService,
    ParaResolverService,
    { provide: ML_API_URL, useValue: mlApiUrl },
  ],
})
export class PagosModule {}
