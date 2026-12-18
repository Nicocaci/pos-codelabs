import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { createScenario, createTestApp, http, login, PASSWORD, PIN, refreshCookie } from './app';
import { resetDb } from './db';

describe('Auth (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let a: Awaited<ReturnType<typeof createScenario>>;
  let b: Awaited<ReturnType<typeof createScenario>>;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });
  beforeEach(async () => {
    await resetDb(prisma);
    a = await createScenario(prisma, 'a');
    b = await createScenario(prisma, 'b');
  });
  afterAll(() => app.close());

  const refresh = (cookie: string) => http(app).post('/auth/refresh').set('Cookie', cookie);
  const me = (bearer: string) => http(app).get('/auth/me').set('Authorization', bearer);
  const pin = (bearer: string, usuarioId: string, value = PIN) =>
    http(app).post('/auth/pin').set('Authorization', bearer).send({ usuarioId, pin: value });

  describe('login', () => {
    it('entra y guarda el refresh en una cookie httpOnly', async () => {
      const response = await http(app)
        .post('/auth/login')
        .send({ email: ' DUENO@a.test ', password: PASSWORD })
        .expect(200);
      expect(response.body).toMatchObject({
        session: {
          user: { id: a.dueno.id, role: 'DUENO' },
          comercio: { id: a.comercio.id },
          sucursal: { id: a.sucursal.id },
          isPinMode: false,
          canChangeSucursal: true,
        },
      });
      expect(JSON.stringify(response.body)).not.toMatch(/hash/i);
      expect(String(response.headers['set-cookie'])).toMatch(/HttpOnly; SameSite=Lax/);
    });

    it('da el mismo error si el email no existe o la contraseña está mal', async () => {
      const attempt = (email: string | null, password: string) =>
        http(app).post('/auth/login').send({ email, password }).expect(401);
      const wrong = await attempt(a.dueno.email, 'otra-clave');
      const unknown = await attempt('nadie@a.test', PASSWORD);
      expect(unknown.body).toEqual(wrong.body);
    });

    it('bloquea después de 5 errores, aun en paralelo, y se libera al vencer', async () => {
      const attempt = (password: string) =>
        http(app).post('/auth/login').send({ email: a.dueno.email, password });
      const results = await Promise.all(Array.from({ length: 8 }, () => attempt('incorrecta')));
      expect(results.filter((r) => r.status === 401)).toHaveLength(5);
      expect(results.filter((r) => r.status === 429)).toHaveLength(3);
      await attempt(PASSWORD).expect(429);

      await prisma.usuario.update({
        where: { id: a.dueno.id },
        data: { loginLockedUntil: new Date(Date.now() - 1000) },
      });
      await attempt(PASSWORD).expect(200);
    });

    it('rechaza usuarios y comercios desactivados', async () => {
      await prisma.usuario.update({ where: { id: a.cajero.id }, data: { isActive: false } });
      await prisma.comercio.update({ where: { id: b.comercio.id }, data: { isActive: false } });
      for (const email of [a.cajero.email, b.dueno.email]) {
        await http(app).post('/auth/login').send({ email, password: PASSWORD }).expect(403);
      }
    });

    it('valida los datos con mensajes en español', async () => {
      const response = await http(app).post('/auth/login').send({ email: 'x' }).expect(400);
      expect(response.body).toMatchObject({ message: 'El email no es válido' });
    });
  });

  describe('sesión', () => {
    it('sin token, o con uno inválido, responde 401', async () => {
      await http(app).get('/auth/me').expect(401);
      await me('Bearer cualquiera').expect(401);
    });

    it('rota el refresh y tolera dos pestañas a la vez', async () => {
      const { cookie } = await login(app, a.dueno.email);
      const results = await Promise.all([refresh(cookie), refresh(cookie)]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      const rotated = results.map(refreshCookie).filter(Boolean);
      expect(rotated).toHaveLength(1);
      await refresh(rotated[0] ?? '').expect(200);
    });

    it('reusar un refresh viejo cierra la sesión', async () => {
      const { cookie, bearer } = await login(app, a.dueno.email);
      const next = refreshCookie(await refresh(cookie).expect(200));
      await prisma.sesion.updateMany({ data: { rotatedAt: new Date(Date.now() - 120_000) } });
      await refresh(cookie).expect(401);
      await refresh(next).expect(401);
      await me(bearer).expect(401);
    });

    it('una sesión vencida no se renueva', async () => {
      const { cookie } = await login(app, a.dueno.email);
      await prisma.sesion.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
      await refresh(cookie).expect(401);
      await http(app).post('/auth/refresh').expect(401);
    });

    it('salir invalida el access y el refresh', async () => {
      const { cookie, bearer } = await login(app, a.dueno.email);
      await http(app).post('/auth/logout').set('Cookie', cookie).expect(204);
      await me(bearer).expect(401);
      await refresh(cookie).expect(401);
    });

    it('desactivar al usuario corta la sesión al instante', async () => {
      const { bearer } = await login(app, a.encargado.email);
      await prisma.usuario.update({ where: { id: a.encargado.id }, data: { isActive: false } });
      await me(bearer).expect(401);
    });
  });

  describe('PIN', () => {
    it('cambia de cajero y deja la sesión en modo PIN', async () => {
      const { bearer } = await login(app, a.dueno.email);
      const response = await pin(bearer, a.cajero.id).expect(200);
      expect(response.body).toMatchObject({ user: { id: a.cajero.id }, isPinMode: true });
      expect((await me(bearer).expect(200)).body).toEqual(response.body);
    });

    it('lista y acepta solo empleados propios de la sucursal', async () => {
      const otra = await prisma.sucursal.create({
        data: { comercioId: a.comercio.id, name: 'Otra' },
      });
      await prisma.usuario.update({
        where: { id: a.encargado.id },
        data: { sucursalId: otra.id },
      });
      const { bearer } = await login(app, a.dueno.email);
      const list = await http(app).get('/auth/pin').set('Authorization', bearer).expect(200);
      expect(list.body).toEqual([{ id: a.cajero.id, name: a.cajero.name, role: 'CAJERO' }]);
      await pin(bearer, a.encargado.id).expect(404);
      await pin(bearer, b.cajero.id).expect(404);
    });

    it('bloquea el PIN a los 5 errores sin cerrar la terminal', async () => {
      const { bearer } = await login(app, a.dueno.email);
      for (let i = 0; i < 5; i++) await pin(bearer, a.cajero.id, '9999').expect(400);
      await pin(bearer, a.cajero.id).expect(429);
      await me(bearer).expect(200);
      await pin(bearer, a.encargado.id).expect(200);
    });
  });

  describe('sucursal de la terminal', () => {
    const change = (bearer: string, sucursalId: string) =>
      http(app).post('/auth/sucursal').set('Authorization', bearer).send({ sucursalId });

    it('el dueño la cambia, pero no a una de otro comercio', async () => {
      const otra = await prisma.sucursal.create({
        data: { comercioId: a.comercio.id, name: 'Otra' },
      });
      const { bearer } = await login(app, a.dueno.email);
      const response = await change(bearer, otra.id).expect(200);
      expect(response.body).toMatchObject({ sucursal: { id: otra.id } });
      await change(bearer, b.sucursal.id).expect(404);
    });

    it('un cajero o una sesión con PIN no pueden', async () => {
      await change((await login(app, a.cajero.email)).bearer, a.sucursal.id).expect(403);
      const { bearer } = await login(app, a.dueno.email);
      await pin(bearer, a.encargado.id).expect(200);
      await change(bearer, a.sucursal.id).expect(403);
    });
  });
});
