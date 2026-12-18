import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { verifySecret } from '../common/hash';
import { PrismaService } from '../prisma/prisma.service';

export const MAX_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

const FIELDS = {
  login: { attempts: 'loginFailedAttempts', lockedUntil: 'loginLockedUntil' },
  pin: { attempts: 'pinFailedAttempts', lockedUntil: 'pinLockedUntil' },
} as const;

/** Verifica contraseñas y PIN con un límite de intentos por usuario. */
@Injectable()
export class AttemptsService {
  constructor(private readonly prisma: PrismaService) {}

  async verify(
    kind: keyof typeof FIELDS,
    id: string,
    storedHash: string | null,
    secret: string,
  ): Promise<boolean> {
    const { attempts, lockedUntil } = FIELDS[kind];
    const now = new Date();
    const lock = { [lockedUntil]: new Date(now.getTime() + LOCK_MINUTES * 60_000) };
    const clear = { [attempts]: 0, [lockedUntil]: null };

    await this.prisma.usuario.updateMany({
      where: { id, [lockedUntil]: { lte: now } },
      data: clear,
    });

    // El intento se descuenta antes de verificar: pedidos en paralelo no saltean el límite.
    const reserved = await this.prisma.usuario.updateMany({
      where: { id, [lockedUntil]: null, [attempts]: { lt: MAX_ATTEMPTS } },
      data: { [attempts]: { increment: 1 } },
    });
    if (reserved.count === 0) {
      await this.prisma.usuario.updateMany({ where: { id, [lockedUntil]: null }, data: lock });
      throw new HttpException(
        `Demasiados intentos. Probá de nuevo en ${LOCK_MINUTES} minutos.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (await verifySecret(storedHash, secret)) {
      await this.prisma.usuario.updateMany({ where: { id }, data: clear });
      return true;
    }
    await this.prisma.usuario.updateMany({
      where: { id, [lockedUntil]: null, [attempts]: { gte: MAX_ATTEMPTS } },
      data: lock,
    });
    return false;
  }
}
