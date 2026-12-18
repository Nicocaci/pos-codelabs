import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TenantContext } from '../tenant/tenant-context';
import { ACCESS_RULE, type AccessRule, type AuthenticatedRequest } from './access';
import { SessionsService } from './sessions.service';

/**
 * Guard global. Toda ruta tiene que declarar su acceso: si se olvida, se rechaza.
 * La sesión se lee de la base en cada pedido, así una baja o un cambio de rol rige al instante.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
    private readonly tenant: TenantContext,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_RULE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (rule?.type === 'public') return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    const session =
      scheme === 'Bearer' && token ? await this.sessions.findByAccessToken(token) : null;
    if (!session) throw new UnauthorizedException('Tu sesión venció. Volvé a entrar.');

    const allowed =
      rule?.type === 'any' ||
      (rule?.type === 'roles' &&
        !session.isPinMode &&
        rule.roles.includes(session.currentUser.role));
    if (!allowed) throw new ForbiddenException('No tenés permiso para hacer esto.');

    request.session = session;
    this.tenant.setComercioId(session.comercioId);
    return true;
  }
}
