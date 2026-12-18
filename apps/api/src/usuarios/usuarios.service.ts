import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { CreateUsuario, UpdateUsuario, Usuario } from '@codelabs-pos/shared';
import type { ActiveSession } from '../auth/sessions.service';
import { hashSecret } from '../common/hash';
import { onUniqueConflict } from '../common/prisma-errors';
import type { UsuarioModel } from '../generated/prisma/models';
import { TenantPrismaService } from '../tenant/tenant-prisma.service';

const DUPLICATED_EMAIL = 'Ya existe un usuario con ese email.';

function toUsuario(user: UsuarioModel): Usuario {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    email: user.email,
    sucursalId: user.sucursalId,
    isActive: user.isActive,
    hasPassword: user.passwordHash !== null,
    hasPin: user.pinHash !== null,
  };
}

@Injectable()
export class UsuariosService {
  constructor(private readonly tenant: TenantPrismaService) {}

  async list(session: ActiveSession): Promise<Usuario[]> {
    const users = await this.tenant.db.usuario.findMany({
      where: this.manageable(session),
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    return users.map(toUsuario);
  }

  async create(session: ActiveSession, input: CreateUsuario): Promise<Usuario> {
    const actor = session.currentUser;
    const sucursalId = input.sucursalId === undefined ? actor.sucursalId : input.sucursalId;
    await this.checkAssignment(session, input.role, sucursalId);

    const passwordHash = input.password ? await hashSecret(input.password) : null;
    const pinHash = input.pin ? await hashSecret(input.pin) : null;
    const user = await onUniqueConflict(DUPLICATED_EMAIL, () =>
      this.tenant.db.usuario.create({
        data: {
          comercioId: session.comercioId,
          sucursalId,
          name: input.name,
          role: input.role,
          email: input.email ?? null,
          passwordHash,
          pinHash,
        },
      }),
    );
    return toUsuario(user);
  }

  async update(session: ActiveSession, id: string, input: UpdateUsuario): Promise<Usuario> {
    const user = await this.findManageable(session, id);

    if (user.role === 'DUENO') {
      const { role, sucursalId, isActive } = input;
      if (role !== undefined || sucursalId !== undefined || isActive !== undefined) {
        throw new ForbiddenException('El rol, la sucursal y el estado del dueño no se cambian.');
      }
    } else {
      const role = input.role ?? user.role;
      if (input.role !== undefined || input.sucursalId !== undefined) {
        const sucursalId = input.sucursalId === undefined ? user.sucursalId : input.sucursalId;
        await this.checkAssignment(session, role, sucursalId);
      }
      const hasLogin = (input.email ?? user.email) !== null && user.passwordHash !== null;
      if (role === 'ENCARGADO' && !hasLogin) {
        throw new BadRequestException('Para ser encargado necesita email y contraseña.');
      }
    }

    const updated = await onUniqueConflict(DUPLICATED_EMAIL, () =>
      this.tenant.db.usuario.update({ where: { id }, data: input }),
    );
    return toUsuario(updated);
  }

  async setPin(session: ActiveSession, id: string, pin: string): Promise<void> {
    await this.findManageable(session, id);
    await this.tenant.db.usuario.update({
      where: { id },
      data: { pinHash: await hashSecret(pin), pinFailedAttempts: 0, pinLockedUntil: null },
    });
  }

  /** Cambia la contraseña de un empleado y cierra las sesiones que había abierto. */
  async setPassword(session: ActiveSession, id: string, password: string): Promise<void> {
    const user = await this.findManageable(session, id);
    if (user.role === 'DUENO') {
      throw new ForbiddenException('La contraseña del dueño la resetea Codelabs.');
    }
    if (!user.email) throw new BadRequestException('Primero cargale un email.');

    const passwordHash = await hashSecret(password);
    await this.tenant.db.$transaction(async (tx) => {
      await tx.usuario.update({
        where: { id },
        data: { passwordHash, loginFailedAttempts: 0, loginLockedUntil: null },
      });
      await tx.sesion.updateMany({
        where: { openedById: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  }

  /** A quiénes administra: el dueño a todos; el encargado, a los cajeros de su sucursal. */
  private manageable({ currentUser }: ActiveSession) {
    if (currentUser.role === 'DUENO') return {};
    return {
      role: 'CAJERO' as const,
      ...(currentUser.sucursalId ? { sucursalId: currentUser.sucursalId } : {}),
    };
  }

  private async findManageable(session: ActiveSession, id: string): Promise<UsuarioModel> {
    const user = await this.tenant.db.usuario.findFirst({
      where: { ...this.manageable(session), id },
    });
    if (!user) throw new NotFoundException('No encontramos ese usuario.');
    return user;
  }

  private async checkAssignment(
    { currentUser }: ActiveSession,
    role: UsuarioModel['role'],
    sucursalId: string | null,
  ): Promise<void> {
    if (currentUser.role !== 'DUENO') {
      if (role !== 'CAJERO') throw new ForbiddenException('Solo podés administrar cajeros.');
      if (currentUser.sucursalId && sucursalId !== currentUser.sucursalId) {
        throw new ForbiddenException('Solo podés administrar cajeros de tu sucursal.');
      }
    }
    if (sucursalId === null) return;
    const sucursal = await this.tenant.db.sucursal.findFirst({
      where: { id: sucursalId, isActive: true },
    });
    if (!sucursal) throw new BadRequestException('Elegí una sucursal activa.');
  }
}
