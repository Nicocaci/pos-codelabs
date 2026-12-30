import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ChooseCajaSchema,
  CreateCajaSchema,
  CreateVentaSchema,
  UpdateCajaSchema,
  VentaQuerySchema,
  VoidSchema,
  type Caja,
  type ChooseCaja,
  type CreateCaja,
  type CreateVenta,
  type PosStatus,
  type UpdateCaja,
  type Venta,
  type VentaQuery,
  type VentaSummary,
  type Void,
} from '@codelabs-pos/shared';
import { AnySession, CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { IdPipe, ZodPipe } from '../common/zod.pipe';
import { CajasService } from './cajas.service';
import { VentasService } from './ventas.service';

@Controller()
export class VentasController {
  constructor(
    private readonly cajas: CajasService,
    private readonly ventas: VentasService,
  ) {}

  @Roles('DUENO', 'ENCARGADO')
  @Get('cajas')
  listCajas(@CurrentSession() session: ActiveSession): Promise<Caja[]> {
    return this.cajas.list(session);
  }

  @Roles('DUENO')
  @Post('cajas')
  createCaja(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CreateCajaSchema)) body: CreateCaja,
  ): Promise<Caja> {
    return this.cajas.create(session, body);
  }

  @Roles('DUENO')
  @Patch('cajas/:id')
  updateCaja(
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(UpdateCajaSchema)) body: UpdateCaja,
  ): Promise<Caja> {
    return this.cajas.update(id, body);
  }

  @AnySession()
  @Get('pos/estado')
  status(@CurrentSession() session: ActiveSession): Promise<PosStatus> {
    return this.cajas.status(session);
  }

  @AnySession()
  @Post('pos/caja')
  @HttpCode(200)
  chooseCaja(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(ChooseCajaSchema)) { cajaId }: ChooseCaja,
  ): Promise<PosStatus> {
    return this.cajas.choose(session, cajaId);
  }

  @AnySession()
  @Post('ventas')
  createVenta(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CreateVentaSchema)) body: CreateVenta,
  ): Promise<Venta> {
    return this.ventas.create(session, body);
  }

  @AnySession()
  @Get('ventas')
  listVentas(
    @CurrentSession() session: ActiveSession,
    @Query(new ZodPipe(VentaQuerySchema)) query: VentaQuery,
  ): Promise<VentaSummary[]> {
    return this.ventas.list(session, query);
  }

  @AnySession()
  @Get('ventas/:id')
  getVenta(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
  ): Promise<Venta> {
    return this.ventas.get(session, id);
  }

  /** Desde el panel: cualquier venta del comercio, por ejemplo para reimprimir la factura. */
  @Roles('DUENO', 'ENCARGADO')
  @Get('ventas/:id/ticket')
  getTicket(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
  ): Promise<Venta> {
    return this.ventas.getForPanel(session, id);
  }

  @AnySession()
  @Post('ventas/:id/anular')
  @HttpCode(200)
  voidVenta(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(VoidSchema)) { reason }: Void,
  ): Promise<Venta> {
    return this.ventas.void(session, id, reason);
  }
}
