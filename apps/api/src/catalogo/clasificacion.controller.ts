import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import {
  CreateProveedorSchema,
  CreateRubroSchema,
  UpdateProveedorSchema,
  UpdateRubroSchema,
  type CreateProveedor,
  type CreateRubro,
  type Proveedor,
  type Rubro,
  type UpdateProveedor,
  type UpdateRubro,
} from '@codelabs-pos/shared';
import { CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { IdPipe, ZodPipe } from '../common/zod.pipe';
import { ClasificacionService } from './clasificacion.service';

@Controller()
@Roles('DUENO', 'ENCARGADO')
export class ClasificacionController {
  constructor(private readonly clasificacion: ClasificacionService) {}

  @Get('rubros')
  listRubros(): Promise<Rubro[]> {
    return this.clasificacion.listRubros();
  }

  @Post('rubros')
  createRubro(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CreateRubroSchema)) body: CreateRubro,
  ): Promise<Rubro> {
    return this.clasificacion.createRubro(session, body);
  }

  @Patch('rubros/:id')
  updateRubro(
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(UpdateRubroSchema)) body: UpdateRubro,
  ): Promise<Rubro> {
    return this.clasificacion.updateRubro(id, body);
  }

  @Get('proveedores')
  listProveedores(): Promise<Proveedor[]> {
    return this.clasificacion.listProveedores();
  }

  @Post('proveedores')
  createProveedor(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CreateProveedorSchema)) body: CreateProveedor,
  ): Promise<Proveedor> {
    return this.clasificacion.createProveedor(session, body);
  }

  @Patch('proveedores/:id')
  updateProveedor(
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(UpdateProveedorSchema)) body: UpdateProveedor,
  ): Promise<Proveedor> {
    return this.clasificacion.updateProveedor(id, body);
  }
}
