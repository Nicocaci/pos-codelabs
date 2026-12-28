import { Module } from '@nestjs/common';
import { SecretBox } from '../common/secret-box';
import { CuentasService } from './cuentas.service';
import { DevolucionesService } from './devoluciones.service';
import { MP_API_URL, mpApiUrl } from './mercado-pago/mp-api';

/** Lo que no depende de las ventas. Va aparte porque Ventas devuelve el pago al anular. */
@Module({
  providers: [
    CuentasService,
    DevolucionesService,
    SecretBox,
    { provide: MP_API_URL, useValue: mpApiUrl },
  ],
  exports: [CuentasService, DevolucionesService, MP_API_URL, SecretBox],
})
export class MercadoPagoModule {}
