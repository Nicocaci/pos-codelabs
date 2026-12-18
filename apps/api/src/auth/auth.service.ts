import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { LoginRequest, PinRequest, PinUser } from '@codelabs-pos/shared';
import { verifySecret } from '../common/hash';
import { PrismaService } from '../prisma/prisma.service';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';
import { AttemptsService } from './attempts.service';
import { canChangeSucursal, SessionsService, type ActiveSession } from './sessions.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantPrismaService,
    private readonly sessions: SessionsService,
    private readonly attempts: AttemptsService,
  ) {}

  async login({ email, password }: LoginRequest) {
    // Sin filtro de comercio: el email es único en todo el sistema y define el comercio.
    const user = await this.prisma.usuario.findUnique({
      where: { email },
      include: { comercio: true, sucursal: true },
    });
    const isValid = user
      ? await this.attempts.verify('login', user.id, user.passwordHash, password)
      : await verifySecret(null, password);
    if (!user || !isValid) throw new UnauthorizedException('Email o contraseña incorrectos.');

    if (!user.comercio.isActive || !user.isActive) {
      throw new ForbiddenException('Tu usuario está desactivado.');
    }
    const sucursal =
      user.sucursal ??
      (await this.prisma.sucursal.findFirst({
        where: { comercioId: user.comercioId, isActive: true },
        orderBy: { createdAt: 'asc' },
      }));
    if (!sucursal?.isActive) throw new ForbiddenException('Tu sucursal está desactivada.');

    return this.sessions.create(user, sucursal.id);
  }

  listPinUsers(session: ActiveSession): Promise<PinUser[]> {
    return this.tenant.db.usuario.findMany({
      where: this.pinUsersWhere(session),
      select: { id: true, name: true, role: true },
      orderBy: { name: 'asc' },
    });
  }

  async switchUser(session: ActiveSession, { usuarioId, pin }: PinRequest): Promise<ActiveSession> {
    const user = await this.tenant.db.usuario.findFirst({
      where: { ...this.pinUsersWhere(session), id: usuarioId },
    });
    if (!user) throw new NotFoundException('Ese empleado no puede usar esta terminal.');

    const isValid = await this.attempts.verify('pin', user.id, user.pinHash, pin);
    // 400 y no 401: la sesión de la terminal sigue siendo válida.
    if (!isValid) throw new BadRequestException('PIN incorrecto.');
    return this.sessions.update(session.id, { currentUserId: user.id, isPinMode: true });
  }

  async changeSucursal(session: ActiveSession, sucursalId: string): Promise<ActiveSession> {
    if (!canChangeSucursal(session)) {
      throw new ForbiddenException('No podés cambiar la sucursal de esta terminal.');
    }
    const sucursal = await this.tenant.db.sucursal.findFirst({
      where: { id: sucursalId, isActive: true },
    });
    if (!sucursal) throw new NotFoundException('No encontramos esa sucursal.');
    return this.sessions.update(session.id, { sucursalId, cajaId: null });
  }

  private pinUsersWhere(session: ActiveSession) {
    return {
      isActive: true,
      pinHash: { not: null },
      OR: [{ sucursalId: null }, { sucursalId: session.sucursalId }],
    };
  }
}
