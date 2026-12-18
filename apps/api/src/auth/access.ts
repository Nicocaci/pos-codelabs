import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Rol } from '@codelabs-pos/shared';
import type { Request } from 'express';
import type { ActiveSession } from './sessions.service';

export type AccessRule =
  | { type: 'public' }
  /** Cualquier sesión, también las que entraron con PIN. */
  | { type: 'any' }
  /** Sesión abierta con contraseña y con alguno de estos roles. */
  | { type: 'roles'; roles: Rol[] };

export const ACCESS_RULE = 'accessRule';

const Access = (rule: AccessRule) => SetMetadata(ACCESS_RULE, rule);

export const Public = () => Access({ type: 'public' });
export const AnySession = () => Access({ type: 'any' });
export const Roles = (...roles: Rol[]) => Access({ type: 'roles', roles });

export type AuthenticatedRequest = Request & { session?: ActiveSession };

export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ActiveSession => {
    const { session } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!session) throw new Error('La ruta no tiene una sesión autenticada');
    return session;
  },
);
