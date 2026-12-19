import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import {
  ComprobanteQuerySchema,
  DatosFiscalesSchema,
  RetryComprobanteSchema,
  SetFacturacionSchema,
  UploadCertificadoSchema,
  type ComprobanteQuery,
  type ComprobanteRow,
  type DatosFiscales,
  type Facturacion,
  type PedidoCertificado,
  type PruebaArca,
  type ResumenComprobantes,
  type RetryComprobante,
  type SetFacturacion,
  type UploadCertificado,
} from '@codelabs-pos/shared';
import { CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { IdPipe, ZodPipe } from '../common/zod.pipe';
import { ComprobantesService } from './comprobantes.service';
import { ConfiguracionService } from './configuracion.service';
import { EmisionService } from './emision.service';

@Controller('facturacion')
export class FacturacionController {
  constructor(
    private readonly configuracion: ConfiguracionService,
    private readonly comprobantes: ComprobantesService,
    private readonly emision: EmisionService,
  ) {}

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

  @Roles('DUENO')
  @Put('estado')
  setEnabled(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(SetFacturacionSchema)) { isEnabled }: SetFacturacion,
  ): Promise<Facturacion> {
    return this.configuracion.setEnabled(session, isEnabled);
  }

  @Roles('DUENO')
  @Post('probar')
  @HttpCode(200)
  async test(@CurrentSession() session: ActiveSession): Promise<PruebaArca> {
    const result = await this.configuracion.test(session);
    void this.emision.run(session.comercioId);
    return result;
  }

  @Roles('DUENO', 'ENCARGADO')
  @Get('comprobantes')
  list(
    @CurrentSession() session: ActiveSession,
    @Query(new ZodPipe(ComprobanteQuerySchema)) query: ComprobanteQuery,
  ): Promise<ComprobanteRow[]> {
    return this.comprobantes.list(session, query);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Get('resumen')
  summary(@CurrentSession() session: ActiveSession): Promise<ResumenComprobantes> {
    return this.comprobantes.summary(session);
  }

  /** Vuelve a intentar todo lo pendiente sin esperar al próximo reintento automático. */
  @Roles('DUENO', 'ENCARGADO')
  @Post('reintentar')
  @HttpCode(204)
  async retryAll(@CurrentSession() { comercioId }: ActiveSession): Promise<void> {
    await this.configuracion.unblock();
    void this.emision.run(comercioId);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Post('comprobantes/:id/reintentar')
  @HttpCode(204)
  async retry(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(RetryComprobanteSchema)) body: RetryComprobante,
  ): Promise<void> {
    await this.comprobantes.retry(session, id, body);
    void this.emision.run(session.comercioId);
  }
}
