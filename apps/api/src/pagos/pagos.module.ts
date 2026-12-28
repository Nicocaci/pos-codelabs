import { Module } from '@nestjs/common';
import { SecretBox } from '../common/secret-box';
import { FacturacionModule } from '../facturacion/facturacion.module';
import { VentasModule } from '../ventas/ventas.module';
import { CobrosPendientesService } from './cobros-pendientes.service';
import { CobrosQrService } from './cobros-qr.service';
import { CuentasService } from './cuentas.service';
import { MP_API_URL, mpApiUrl } from './mercado-pago/mp-api';
import { PagosController } from './pagos.controller';

@Module({
  imports: [FacturacionModule, VentasModule],
  controllers: [PagosController],
  providers: [
    CobrosPendientesService,
    CobrosQrService,
    CuentasService,
    SecretBox,
    { provide: MP_API_URL, useValue: mpApiUrl },
  ],
})
export class PagosModule {}
