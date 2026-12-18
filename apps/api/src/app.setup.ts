import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { Env } from './config/env';

/** Configuración HTTP compartida entre main.ts y los tests e2e. */
export function setupApp(app: INestApplication, env: Env): void {
  app.use(cookieParser());
  // Una planilla de 5.000 filas supera el límite de 100 kB que trae Express.
  (app as NestExpressApplication).useBodyParser('json', { limit: '5mb' });
  if (env.CORS_ORIGIN) {
    app.enableCors({
      origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: true,
    });
  }
}
