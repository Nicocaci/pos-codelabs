import { Module } from '@nestjs/common';
import { SecretBox } from '../common/secret-box';
import { AccesosService } from './accesos.service';
import { ARCA_ENDPOINTS, arcaEndpoints } from './arca/endpoints';
import { ComprobantesService } from './comprobantes.service';
import { ConfiguracionService } from './configuracion.service';
import { EmisionService } from './emision.service';
import { FacturacionController } from './facturacion.controller';
import { ReintentosService } from './reintentos.service';

@Module({
  controllers: [FacturacionController],
  providers: [
    AccesosService,
    ComprobantesService,
    ConfiguracionService,
    EmisionService,
    ReintentosService,
    SecretBox,
    { provide: ARCA_ENDPOINTS, useValue: arcaEndpoints },
  ],
  exports: [ComprobantesService, EmisionService],
})
export class FacturacionModule {}
