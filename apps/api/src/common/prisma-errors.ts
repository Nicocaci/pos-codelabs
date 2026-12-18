import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';

/** Traduce la violación de una clave única a un 409 con un mensaje para el usuario. */
export async function onUniqueConflict<T>(message: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException(message);
    }
    throw error;
  }
}
