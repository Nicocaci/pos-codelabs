import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import type { Env } from './config/env';

/** Configuración HTTP compartida entre main.ts y los tests e2e. */
export function setupApp(app: INestApplication, env: Env): void {
  app.use(cookieParser());
  if (env.CORS_ORIGIN) {
    app.enableCors({
      origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: true,
    });
  }
}
