import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadEnv } from './config/env';

async function bootstrap(): Promise<void> {
  // En Railway las variables vienen del entorno; en local, del .env (no pisa las existentes).
  if (existsSync('.env')) process.loadEnvFile('.env');
  const env = loadEnv();

  const app = await NestFactory.create(AppModule);
  if (env.CORS_ORIGIN) {
    app.enableCors({
      origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: true,
    });
  }
  app.enableShutdownHooks();

  await app.listen(env.PORT);
  Logger.log(`API escuchando en http://localhost:${env.PORT}`, 'Bootstrap');
}

void bootstrap();
