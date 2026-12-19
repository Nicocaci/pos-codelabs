import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import {
  DatosFiscalesSchema,
  UploadCertificadoSchema,
  type DatosFiscales,
  type Facturacion,
  type PedidoCertificado,
  type UploadCertificado,
} from '@codelabs-pos/shared';
import { CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { ZodPipe } from '../common/zod.pipe';
import { ConfiguracionService } from './configuracion.service';

@Controller('facturacion')
export class FacturacionController {
  constructor(private readonly configuracion: ConfiguracionService) {}

  @Roles('DUENO')
  @Get()
  get(): Promise<Facturacion> {
    return this.configuracion.get();
  }

  @Roles('DUENO')
  @Put('datos')
  saveDatos(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(DatosFiscalesSchema)) body: DatosFiscales,
  ): Promise<Facturacion> {
    return this.configuracion.saveDatos(session, body);
  }

  @Roles('DUENO')
  @Post('certificado/pedido')
  @HttpCode(200)
  requestCertificate(@CurrentSession() session: ActiveSession): Promise<PedidoCertificado> {
    return this.configuracion.requestCertificate(session);
  }

  @Roles('DUENO')
  @Post('certificado')
  @HttpCode(200)
  uploadCertificate(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(UploadCertificadoSchema)) { certificate }: UploadCertificado,
  ): Promise<Facturacion> {
    return this.configuracion.uploadCertificate(session, certificate);
  }
}
