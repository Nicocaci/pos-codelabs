import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import {
  CreateUsuarioSchema,
  SetPasswordSchema,
  SetPinSchema,
  UpdateUsuarioSchema,
  type CreateUsuario,
  type UpdateUsuario,
  type Usuario,
} from '@codelabs-pos/shared';
import { CurrentSession, Roles } from '../auth/access';
import type { ActiveSession } from '../auth/sessions.service';
import { IdPipe, ZodPipe } from '../common/zod.pipe';
import { UsuariosService } from './usuarios.service';

@Controller('usuarios')
@Roles('DUENO', 'ENCARGADO')
export class UsuariosController {
  constructor(private readonly usuarios: UsuariosService) {}

  @Get()
  list(@CurrentSession() session: ActiveSession): Promise<Usuario[]> {
    return this.usuarios.list(session);
  }

  @Post()
  create(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodPipe(CreateUsuarioSchema)) body: CreateUsuario,
  ): Promise<Usuario> {
    return this.usuarios.create(session, body);
  }

  @Patch(':id')
  update(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(UpdateUsuarioSchema)) body: UpdateUsuario,
  ): Promise<Usuario> {
    return this.usuarios.update(session, id, body);
  }

  @Put(':id/pin')
  @HttpCode(204)
  setPin(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(SetPinSchema)) body: { pin: string },
  ): Promise<void> {
    return this.usuarios.setPin(session, id, body.pin);
  }

  @Roles('DUENO')
  @Put(':id/password')
  @HttpCode(204)
  setPassword(
    @CurrentSession() session: ActiveSession,
    @Param('id', IdPipe) id: string,
    @Body(new ZodPipe(SetPasswordSchema)) body: { password: string },
  ): Promise<void> {
    return this.usuarios.setPassword(session, id, body.password);
  }
}
