import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  CierreQuerySchema,
  CloseTurnoSchema,
  CreateArqueoSchema,
  CreateCashMovementSchema,
  OpenTurnoSchema,
  VoidSchema,
  type Arqueo,
  type CashMovement,
  type Cierre,
  type CierreDetail,
  type CierreQuery,
  type CloseTurno,
  type CreateArqueo,
  type CreateCashMovement,
  type OpenTurno,
  type PosStatus,
  type TurnoSummary,
  type Void,
} from '@codelabs-pos/shared';
import { AnySession, CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { IdPipe, ZodPipe } from '../common/zod.pipe';
import { CierresService } from './cierres.service';
import { MovimientosService } from './movimientos.service';
import { TurnosService } from './turnos.service';

@Controller()
export class TurnosController {
  constructor(
    private readonly turnos: TurnosService,
    private readonly movimientos: MovimientosService,
    private readonly cierres: CierresService,
  ) {}

  @AnySession()
  @Post('turnos')
  open(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(OpenTurnoSchema)) { initialCashCents }: OpenTurno,
  ): Promise<PosStatus> {
    return this.turnos.open(session, initialCashCents);
  }

  @AnySession()
  @Get('turnos/actual')
  summary(@CurrentSession() session: ActiveSession): Promise<TurnoSummary> {
    return this.turnos.summary(session);
  }

  @AnySession()
  @Post('turnos/cerrar')
  @HttpCode(200)
  close(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CloseTurnoSchema)) body: CloseTurno,
  ): Promise<TurnoSummary> {
    return this.turnos.close(session, body);
  }

  @AnySession()
  @Post('turnos/arqueos')
  count(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CreateArqueoSchema)) body: CreateArqueo,
  ): Promise<Arqueo> {
    return this.turnos.count(session, body);
  }

  @AnySession()
  @Get('turnos/movimientos')
  listMovements(@CurrentSession() session: ActiveSession): Promise<CashMovement[]> {
    return this.movimientos.list(session);
  }

  @AnySession()
  @Post('turnos/movimientos')
  createMovement(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CreateCashMovementSchema)) body: CreateCashMovement,
  ): Promise<CashMovement> {
    return this.movimientos.create(session, body);
  }

  @AnySession()
  @Post('turnos/movimientos/:id/anular')
  @HttpCode(200)
  voidMovement(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(VoidSchema)) { reason }: Void,
  ): Promise<CashMovement> {
    return this.movimientos.void(session, id, reason);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Get('cierres')
  listCierres(
    @CurrentSession() session: ActiveSession,
    @Query(new ZodPipe(CierreQuerySchema)) query: CierreQuery,
  ): Promise<Cierre[]> {
    return this.cierres.list(session, query);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Get('cierres/:id')
  getCierre(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
  ): Promise<CierreDetail> {
    return this.cierres.get(session, id);
  }
}
