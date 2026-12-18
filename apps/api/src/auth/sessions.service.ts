import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { IdSchema, type SessionInfo } from '@codelabs-pos/shared';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Margen para dos pestañas que renuevan a la vez o una respuesta que se perdió. */
const ROTATION_GRACE_MS = 60_000;

const include = {
  comercio: true,
  sucursal: true,
  openedBy: true,
  currentUser: true,
} satisfies Prisma.SesionInclude;

export type ActiveSession = Prisma.SesionGetPayload<{ include: typeof include }>;

const AccessPayloadSchema = z.object({ sid: IdSchema, cid: IdSchema });

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

function newRefreshToken(sessionId: string): { token: string; hash: string } {
  const token = `${sessionId}.${randomBytes(32).toString('base64url')}`;
  return { token, hash: sha256(token) };
}

export function canChangeSucursal(session: ActiveSession): boolean {
  const { role, sucursalId } = session.currentUser;
  return !session.isPinMode && role !== 'CAJERO' && sucursalId === null;
}

export function toSessionInfo(session: ActiveSession): SessionInfo {
  const { currentUser, comercio, sucursal } = session;
  return {
    user: { id: currentUser.id, name: currentUser.name, role: currentUser.role },
    comercio: { id: comercio.id, name: comercio.name },
    sucursal: { id: sucursal.id, name: sucursal.name },
    isPinMode: session.isPinMode,
    canChangeSucursal: canChangeSucursal(session),
  };
}

/**
 * Ciclo de vida de las sesiones. Usa el cliente sin filtro porque corre antes de
 * conocer el comercio: cada consulta va por el id de la sesión.
 */
@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async create(user: { id: string; comercioId: string }, sucursalId: string) {
    const id = randomUUID();
    const { token, hash } = newRefreshToken(id);
    const session = await this.prisma.sesion.create({
      data: {
        id,
        comercioId: user.comercioId,
        sucursalId,
        openedById: user.id,
        currentUserId: user.id,
        refreshHash: hash,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
      include,
    });
    return { session, refreshToken: token };
  }

  signAccessToken(session: ActiveSession): Promise<string> {
    return this.jwt.signAsync({ sid: session.id, cid: session.comercioId });
  }

  async findByAccessToken(token: string): Promise<ActiveSession | null> {
    const raw: unknown = await this.jwt.verifyAsync<object>(token).catch(() => null);
    const payload = AccessPayloadSchema.safeParse(raw);
    if (!payload.success) return null;
    const session = await this.findActive(payload.data.sid);
    return session?.comercioId === payload.data.cid ? session : null;
  }

  async findActive(id: string): Promise<ActiveSession | null> {
    const session = await this.prisma.sesion.findUnique({ where: { id }, include });
    const isActive =
      session !== null &&
      session.revokedAt === null &&
      session.expiresAt > new Date() &&
      session.comercio.isActive &&
      session.sucursal.isActive &&
      session.openedBy.isActive &&
      session.currentUser.isActive;
    return isActive ? session : null;
  }

  /**
   * Rota el refresh token. Si llega uno ya usado fuera del margen, se asume robado
   * y se cierra la sesión. Sin `refreshToken` en la respuesta, la cookie no cambia.
   */
  async refresh(token: string): Promise<{ session: ActiveSession; refreshToken?: string } | null> {
    const id = IdSchema.safeParse(token.split('.')[0]);
    if (!id.success || !(await this.findActive(id.data))) return null;

    const hash = sha256(token);
    const now = new Date();
    const next = newRefreshToken(id.data);
    // La condición sobre refreshHash hace que solo un pedido simultáneo pueda rotar.
    const rotated = await this.prisma.sesion.updateMany({
      where: { id: id.data, refreshHash: hash, revokedAt: null },
      data: {
        refreshHash: next.hash,
        previousRefreshHash: hash,
        rotatedAt: now,
        expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
      },
    });
    const session = await this.findActive(id.data);
    if (!session) return null;
    if (rotated.count === 1) return { session, refreshToken: next.token };

    const isRecent = now.getTime() - session.rotatedAt.getTime() < ROTATION_GRACE_MS;
    if (session.previousRefreshHash === hash && isRecent) return { session };

    await this.prisma.sesion.updateMany({
      where: { id: id.data, revokedAt: null },
      data: { revokedAt: now },
    });
    return null;
  }

  /** Cierra la sesión dueña del refresh token, si es válido. */
  async revokeByRefreshToken(token: string): Promise<void> {
    const hash = sha256(token);
    const id = IdSchema.safeParse(token.split('.')[0]);
    if (!id.success) return;
    await this.prisma.sesion.updateMany({
      where: {
        id: id.data,
        revokedAt: null,
        OR: [{ refreshHash: hash }, { previousRefreshHash: hash }],
      },
      data: { revokedAt: new Date() },
    });
  }

  update(
    id: string,
    data: {
      currentUserId?: string;
      isPinMode?: boolean;
      sucursalId?: string;
      cajaId?: string | null;
    },
  ): Promise<ActiveSession> {
    return this.prisma.sesion.update({ where: { id }, data, include });
  }
}
