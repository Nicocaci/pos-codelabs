import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import {
  AuthorizeMpSchema,
  CiudadesQuerySchema,
  MpLocationSchema,
  VoidSchema,
  type AuthorizeMp,
  type CiudadesQuery,
  type ConexionMp,
  type MpLocation,
  type PagoParaResolver,
  type Void,
} from '@codelabs-pos/shared';
import { CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { IdPipe, ZodPipe } from '../common/zod.pipe';
import { ConexionService } from './conexion.service';
import { ParaResolverService } from './para-resolver.service';

/** Mercado Pago en el panel: la cuenta (dueño) y los pagos para resolver. */
@Controller('pagos')
export class ConexionController {
  constructor(
    private readonly conexion: ConexionService,
    private readonly paraResolver: ParaResolverService,
  ) {}

  @Roles('DUENO')
  @Get('mercado-pago')
  get(): Promise<ConexionMp> {
    return this.conexion.get();
  }

  @Roles('DUENO')
  @Post('mercado-pago/conectar')
  @HttpCode(200)
  start(@CurrentSession() session: ActiveSession): Promise<{ url: string }> {
    return this.conexion.start(session);
  }

  @Roles('DUENO')
  @Post('mercado-pago/autorizar')
  @HttpCode(200)
  authorize(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(AuthorizeMpSchema)) body: AuthorizeMp,
  ): Promise<ConexionMp> {
    return this.conexion.authorize(session, body);
  }

  @Roles('DUENO')
  @Post('mercado-pago/desconectar')
  @HttpCode(200)
  disconnect(): Promise<ConexionMp> {
    return this.conexion.disconnect();
  }

  @Roles('DUENO')
  @Get('mercado-pago/ciudades')
  listCities(
    @Query(new ZodPipe(CiudadesQuerySchema)) { provincia }: CiudadesQuery,
  ): Promise<string[]> {
    return this.conexion.listCities(provincia);
  }

  @Roles('DUENO')
  @Put('mercado-pago/sucursales/:id')
  setLocation(
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(MpLocationSchema)) body: MpLocation,
  ): Promise<ConexionMp> {
    return this.conexion.setLocation(id, body);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Get('para-resolver')
  list(@CurrentSession() session: ActiveSession): Promise<PagoParaResolver[]> {
    return this.paraResolver.list(session);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Post('para-resolver/:id/guardar-venta')
  @HttpCode(200)
  saveSale(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
  ): Promise<PagoParaResolver[]> {
    return this.paraResolver.saveSale(session, id);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Post('para-resolver/:id/devolver')
  @HttpCode(200)
  refund(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
  ): Promise<PagoParaResolver[]> {
    return this.paraResolver.refund(session, id);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Post('para-resolver/:id/resuelto')
  @HttpCode(200)
  dismiss(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(VoidSchema)) { reason }: Void,
  ): Promise<PagoParaResolver[]> {
    return this.paraResolver.dismiss(session, id, reason);
  }
}
