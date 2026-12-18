import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma 7 no carga el .env solo. No pisa variables ya definidas (por ejemplo en los tests e2e).
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx --conditions=source prisma/seed.ts',
  },
  datasource: {
    // Vacío solo para que `prisma generate` funcione sin .env (por ejemplo, en el postinstall).
    url: process.env['DATABASE_URL'] ?? '',
  },
});
