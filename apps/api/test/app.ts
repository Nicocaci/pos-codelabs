import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthResponseSchema, type Rol } from '@codelabs-pos/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { hashSecret } from '../src/common/hash';
import { createComercio } from '../src/comercios/create-comercio';
import { loadEnv } from '../src/config/env';
import { ARCA_ENDPOINTS, type ArcaEndpoints } from '../src/facturacion/arca/endpoints';
import { ML_API_URL } from '../src/pagos/conexion.service';
import { MP_API_URL } from '../src/pagos/mercado-pago/mp-api';
import { PrismaService } from '../src/prisma/prisma.service';

export const PASSWORD = 'Clave1234';
export const PIN = '1234';

/** Ningún test llega al ARCA real: sin uno simulado, la conexión falla. */
const NO_ARCA: ArcaEndpoints = {
  HOMOLOGACION: { wsaa: 'http://127.0.0.1:1', wsfe: 'http://127.0.0.1:1' },
  PRODUCCION: { wsaa: 'http://127.0.0.1:1', wsfe: 'http://127.0.0.1:1' },
};

/** Tampoco se llega al Mercado Pago real. */
const NO_MP = 'http://127.0.0.1:1';

export async function createTestApp(arca = NO_ARCA, mpUrl = NO_MP) {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ARCA_ENDPOINTS)
    .useValue(arca)
    .overrideProvider(MP_API_URL)
    .useValue(mpUrl)
    .overrideProvider(ML_API_URL)
    .useValue(mpUrl)
    .compile();
  const app = moduleRef.createNestApplication();
  setupApp(app, loadEnv());
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

/** Comercio con dueño, encargado y cajero. `key` diferencia los emails. */
export async function createScenario(prisma: PrismaService, key: string) {
  const base = await createComercio(prisma, {
    name: `Comercio ${key}`,
    owner: { name: `Dueño ${key}`, email: `dueno@${key}.test`, password: PASSWORD },
  });
  const passwordHash = await hashSecret(PASSWORD);
  const pinHash = await hashSecret(PIN);
  const addUser = (role: Rol) =>
    prisma.usuario.create({
      data: {
        comercioId: base.comercio.id,
        name: `${role} ${key}`,
        role,
        email: `${role.toLowerCase()}@${key}.test`,
        passwordHash,
        pinHash,
      },
    });
  return { ...base, encargado: await addUser('ENCARGADO'), cajero: await addUser('CAJERO') };
}

export function http(app: INestApplication) {
  return request(app.getHttpServer());
}

export async function login(app: INestApplication, email: string | null, password = PASSWORD) {
  const response = await http(app).post('/auth/login').send({ email, password }).expect(200);
  const { accessToken, session } = AuthResponseSchema.parse(response.body);
  return { bearer: `Bearer ${accessToken}`, session, cookie: refreshCookie(response) };
}

/** Devuelve el par nombre=valor de la cookie de refresh, o '' si no se envió. */
export function refreshCookie(response: request.Response): string {
  const header = response.headers['set-cookie'] as unknown as string[] | undefined;
  return header?.find((value) => value.startsWith('pos_refresh='))?.split(';')[0] ?? '';
}
