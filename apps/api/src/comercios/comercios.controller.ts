import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import {
  CreateSucursalSchema,
  UpdateComercioSchema,
  UpdateSucursalSchema,
  type Comercio,
  type CreateSucursal,
  type Sucursal,
  type UpdateComercio,
  type UpdateSucursal,
} from '@codelabs-pos/shared';
import { CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { IdPipe, ZodPipe } from '../common/zod.pipe';
import { ComerciosService } from './comercios.service';

@Controller()
export class ComerciosController {
  constructor(private readonly comercios: ComerciosService) {}

  @Roles('DUENO', 'ENCARGADO')
  @Get('comercio')
  getComercio(@CurrentSession() session: ActiveSession): Promise<Comercio> {
    return this.comercios.getComercio(session);
  }

  @Roles('DUENO')
  @Patch('comercio')
  updateComercio(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(UpdateComercioSchema)) body: UpdateComercio,
  ): Promise<Comercio> {
    return this.comercios.updateComercio(session, body);
  }

  @Roles('DUENO', 'ENCARGADO')
  @Get('sucursales')
  listSucursales(): Promise<Sucursal[]> {
    return this.comercios.listSucursales();
  }

  @Roles('DUENO')
  @Post('sucursales')
  createSucursal(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CreateSucursalSchema)) body: CreateSucursal,
  ): Promise<Sucursal> {
    return this.comercios.createSucursal(session, body);
  }

  @Roles('DUENO')
  @Patch('sucursales/:id')
  updateSucursal(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(UpdateSucursalSchema)) body: UpdateSucursal,
  ): Promise<Sucursal> {
    return this.comercios.updateSucursal(session, id, body);
  }
}
