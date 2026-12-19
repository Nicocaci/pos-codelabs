import { Module } from '@nestjs/common';
import { SecretBox } from '../common/secret-box';
import { ConfiguracionService } from './configuracion.service';
import { FacturacionController } from './facturacion.controller';

@Module({
  controllers: [FacturacionController],
  providers: [ConfiguracionService, SecretBox],
})
export class FacturacionModule {}
