import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ChooseCajaSchema,
  CloseTurnoSchema,
  CreateCajaSchema,
  CreateVentaSchema,
  OpenTurnoSchema,
  UpdateCajaSchema,
  VentaQuerySchema,
  VoidVentaSchema,
  type Caja,
  type ChooseCaja,
  type CloseTurno,
  type CreateCaja,
  type CreateVenta,
  type OpenTurno,
  type PosStatus,
  type TurnoSummary,
  type UpdateCaja,
  type Venta,
  type VentaQuery,
  type VentaSummary,
  type VoidVenta,
} from '@codelabs-pos/shared';
import { AnySession, CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { IdPipe, ZodPipe } from '../common/zod.pipe';
import { CajasService } from './cajas.service';
import { TurnosService } from './turnos.service';
import { VentasService } from './ventas.service';

@Controller()
export class VentasController {
  constructor(
    private readonly cajas: CajasService,
    private readonly turnos: TurnosService,
    private readonly ventas: VentasService,
  ) {}

  @Roles('DUENO', 'ENCARGADO')
  @Get('cajas')
  listCajas(): Promise<Caja[]> {
    return this.cajas.list();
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
  @Post('turnos')
  openTurno(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(OpenTurnoSchema)) { initialCashCents }: OpenTurno,
  ): Promise<PosStatus> {
    return this.turnos.open(session, initialCashCents);
  }

  @AnySession()
  @Get('turnos/actual')
  turnoSummary(@CurrentSession() session: ActiveSession): Promise<TurnoSummary> {
    return this.turnos.summary(session);
  }

  @AnySession()
  @Post('turnos/cerrar')
  @HttpCode(200)
  closeTurno(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CloseTurnoSchema)) { turnoId, countedCashCents }: CloseTurno,
  ): Promise<TurnoSummary> {
    return this.turnos.close(session, turnoId, countedCashCents);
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

  @AnySession()
  @Post('ventas/:id/anular')
  @HttpCode(200)
  voidVenta(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(VoidVentaSchema)) { reason }: VoidVenta,
  ): Promise<Venta> {
    return this.ventas.void(session, id, reason);
  }
}
