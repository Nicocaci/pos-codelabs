import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

/** Ejecuta un comando interno con una conexión propia y muestra los errores de forma clara. */
export function runCommand(command: (prisma: PrismaClient) => Promise<void>): void {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env['DATABASE_URL'] }),
  });
  command(prisma)
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => void prisma.$disconnect());
}

export function generatePassword(): string {
  return randomBytes(12).toString('base64url');
}
