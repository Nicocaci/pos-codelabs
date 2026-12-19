import type { INestApplication } from '@nestjs/common';
import type { Sucursal, Usuario } from '@codelabs-pos/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { createScenario, createTestApp, http, login, PASSWORD, PIN } from './app';
import { resetDb } from './db';

type Method = 'get' | 'post' | 'patch' | 'put';

describe('Panel: comercio, sucursales y usuarios (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let a: Awaited<ReturnType<typeof createScenario>>;
  let b: Awaited<ReturnType<typeof createScenario>>;
  let dueno: string;
  let encargado: string;
  let cajero: string;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });
  beforeEach(async () => {
    await resetDb(prisma);
    a = await createScenario(prisma, 'a');
    b = await createScenario(prisma, 'b');
    dueno = (await login(app, a.dueno.email)).bearer;
    encargado = (await login(app, a.encargado.email)).bearer;
    cajero = (await login(app, a.cajero.email)).bearer;
  });
  afterAll(() => app.close());

  const call = (bearer: string, method: Method, path: string, body?: object) =>
    http(app)[method](path).set('Authorization', bearer).send(body);
  const addSucursal = (name: string) =>
    prisma.sucursal.create({ data: { comercioId: a.comercio.id, name } });

  describe('permisos', () => {
    const routes: [Method, string][] = [
      ['get', '/comercio'],
      ['patch', '/comercio'],
      ['get', '/sucursales'],
      ['post', '/sucursales'],
      ['patch', '/sucursales/:sucursal'],
      ['get', '/usuarios'],
      ['post', '/usuarios'],
      ['patch', '/usuarios/:usuario'],
      ['put', '/usuarios/:usuario/pin'],
      ['put', '/usuarios/:usuario/password'],
    ];

    it.each(routes)('%s %s: rechaza sin sesión, a cajeros y a sesiones con PIN', async (m, p) => {
      const path = p.replace(':sucursal', a.sucursal.id).replace(':usuario', a.cajero.id);
      await http(app)[m](path).expect(401);
      await call(cajero, m, path, {}).expect(403);

      // Aunque el PIN sea del dueño, la sesión con PIN no entra al panel.
      await call(dueno, 'put', `/usuarios/${a.dueno.id}/pin`, { pin: PIN }).expect(204);
      await call(dueno, 'post', '/auth/pin', { usuarioId: a.dueno.id, pin: PIN }).expect(200);
      await call(dueno, m, path, {}).expect(403);
    });

    it('lo exclusivo del dueño se rechaza al encargado', async () => {
      await call(encargado, 'patch', '/comercio', { name: 'X' }).expect(403);
      await call(encargado, 'post', '/sucursales', { name: 'X' }).expect(403);
      await call(encargado, 'patch', `/sucursales/${a.sucursal.id}`, { name: 'X' }).expect(403);
      const password = { password: 'OtraClave1' };
      await call(encargado, 'put', `/usuarios/${a.cajero.id}/password`, password).expect(403);
    });
  });

  describe('otro comercio', () => {
    it('no aparece en los listados', async () => {
      const comercio = await call(dueno, 'get', '/comercio').expect(200);
      expect(comercio.body).toEqual({
        id: a.comercio.id,
        name: a.comercio.name,
        ticketWidthMm: 80,
        cashierDiscountPercent: 10,
      });
      const sucursales = await call(dueno, 'get', '/sucursales').expect(200);
      expect((sucursales.body as Sucursal[]).map((s) => s.id)).toEqual([a.sucursal.id]);
      const usuarios = await call(dueno, 'get', '/usuarios').expect(200);
      expect((usuarios.body as Usuario[]).map((u) => u.id).sort()).toEqual(
        [a.dueno.id, a.encargado.id, a.cajero.id].sort(),
      );
      expect(JSON.stringify(usuarios.body)).not.toContain('argon2');
    });

    it('no se puede modificar por id', async () => {
      const usuario = `/usuarios/${b.cajero.id}`;
      await call(dueno, 'patch', `/sucursales/${b.sucursal.id}`, { name: 'X' }).expect(404);
      await call(dueno, 'patch', usuario, { name: 'X' }).expect(404);
      await call(dueno, 'put', `${usuario}/pin`, { pin: '9999' }).expect(404);
      await call(dueno, 'put', `${usuario}/password`, { password: 'OtraClave1' }).expect(404);
      expect(await prisma.usuario.findUnique({ where: { id: b.cajero.id } })).toEqual(b.cajero);
    });

    it('ignora un comercioId enviado en el body', async () => {
      const comercioId = b.comercio.id;
      await call(dueno, 'post', '/sucursales', { name: 'Nueva', comercioId }).expect(201);
      await call(dueno, 'patch', '/comercio', { name: 'Nuevo', id: comercioId }).expect(200);
      expect(await prisma.sucursal.count({ where: { comercioId } })).toBe(1);
      const other = await prisma.comercio.findUniqueOrThrow({ where: { id: comercioId } });
      expect(other.name).toBe(b.comercio.name);
    });

    it('no se puede asignar un empleado a una sucursal ajena', async () => {
      const sucursalId = b.sucursal.id;
      const nuevo = { name: 'Nuevo', role: 'CAJERO', pin: PIN, sucursalId };
      await call(dueno, 'post', '/usuarios', nuevo).expect(400);
      await call(dueno, 'patch', `/usuarios/${a.cajero.id}`, { sucursalId }).expect(400);
    });
  });

  describe('sucursales', () => {
    it('crea, edita y desactiva', async () => {
      const created = await call(dueno, 'post', '/sucursales', {
        name: ' Centro ',
        address: 'Corrientes 1234',
      }).expect(201);
      const { id, ...rest } = created.body as Sucursal;
      expect(rest).toEqual({
        name: 'Centro',
        address: 'Corrientes 1234',
        salesPoint: null,
        isActive: true,
      });
      const changes = { address: '', isActive: false };
      const updated = await call(dueno, 'patch', `/sucursales/${id}`, changes).expect(200);
      expect(updated.body).toEqual({
        id,
        name: 'Centro',
        address: null,
        salesPoint: null,
        isActive: false,
      });
    });

    it('no repite nombres ni desactiva la sucursal en uso', async () => {
      await call(dueno, 'post', '/sucursales', { name: a.sucursal.name }).expect(409);
      const path = `/sucursales/${a.sucursal.id}`;
      await call(dueno, 'patch', path, { isActive: false }).expect(400);
    });
  });

  describe('usuarios', () => {
    it('el dueño crea un cajero solo con PIN, que puede tomar la terminal', async () => {
      const response = await call(dueno, 'post', '/usuarios', {
        name: 'Carla',
        role: 'CAJERO',
        pin: '4321',
      }).expect(201);
      const { id, ...rest } = response.body as Usuario;
      expect(rest).toEqual({
        name: 'Carla',
        role: 'CAJERO',
        email: null,
        sucursalId: null,
        isActive: true,
        hasPassword: false,
        hasPin: true,
      });
      await call(dueno, 'post', '/auth/pin', { usuarioId: id, pin: '4321' }).expect(200);
    });

    it.each([
      ['rol de dueño', { role: 'DUENO', email: 'x@a.test', password: PASSWORD }],
      ['encargado sin email', { role: 'ENCARGADO', pin: PIN }],
      ['cajero sin PIN ni email', { role: 'CAJERO' }],
      ['email sin contraseña', { role: 'CAJERO', email: 'x@a.test', pin: PIN }],
      ['PIN con letras', { role: 'CAJERO', pin: '12a4' }],
    ])('rechaza crear: %s', async (_case, data) => {
      await call(dueno, 'post', '/usuarios', { name: 'X', ...data }).expect(400);
    });

    it('no repite emails, ni siquiera entre comercios', async () => {
      const data = { name: 'X', role: 'CAJERO', password: PASSWORD, email: b.dueno.email };
      await call(dueno, 'post', '/usuarios', data).expect(409);
      const { email } = b.dueno;
      await call(dueno, 'patch', `/usuarios/${a.cajero.id}`, { email }).expect(409);
    });

    it('el encargado administra cajeros, pero no a otros roles', async () => {
      const list = await call(encargado, 'get', '/usuarios').expect(200);
      expect((list.body as Usuario[]).map((u) => u.id)).toEqual([a.cajero.id]);
      const path = `/usuarios/${a.cajero.id}`;
      await call(encargado, 'patch', path, { name: 'Otro' }).expect(200);
      await call(encargado, 'put', `${path}/pin`, { pin: '9999' }).expect(204);
      await call(encargado, 'patch', path, { role: 'ENCARGADO' }).expect(403);
      await call(encargado, 'patch', `/usuarios/${a.dueno.id}`, { name: 'X' }).expect(404);
      await call(encargado, 'put', `/usuarios/${a.dueno.id}/pin`, { pin: PIN }).expect(404);
      const data = { name: 'X', role: 'ENCARGADO', email: 'x@a.test', password: PASSWORD };
      await call(encargado, 'post', '/usuarios', data).expect(403);
    });

    it('un encargado con sucursal fija solo administra la suya', async () => {
      const otra = await addSucursal('Otra');
      await prisma.usuario.update({
        where: { id: a.encargado.id },
        data: { sucursalId: a.sucursal.id },
      });
      const data = { name: 'X', role: 'CAJERO', pin: PIN };
      const created = await call(encargado, 'post', '/usuarios', data).expect(201);
      expect(created.body).toMatchObject({ sucursalId: a.sucursal.id });
      await call(encargado, 'post', '/usuarios', { ...data, sucursalId: otra.id }).expect(403);
      const path = `/usuarios/${(created.body as Usuario).id}`;
      await call(encargado, 'patch', path, { sucursalId: otra.id }).expect(403);
      await call(encargado, 'patch', `/usuarios/${a.cajero.id}`, { name: 'X' }).expect(404);
    });

    it('el dueño resetea la contraseña de un empleado y cierra sus sesiones', async () => {
      const path = `/usuarios/${a.encargado.id}/password`;
      await call(dueno, 'put', path, { password: 'corta' }).expect(400);
      await call(dueno, 'put', path, { password: 'ClaveNueva1' }).expect(204);
      await call(encargado, 'get', '/auth/me').expect(401);
      await login(app, a.encargado.email, 'ClaveNueva1');
    });

    it('resetear el PIN también lo desbloquea', async () => {
      const attempt = (pin: string) =>
        call(dueno, 'post', '/auth/pin', { usuarioId: a.cajero.id, pin });
      for (let i = 0; i < 5; i++) await attempt('0000').expect(400);
      await attempt(PIN).expect(429);
      await call(encargado, 'put', `/usuarios/${a.cajero.id}/pin`, { pin: '2468' }).expect(204);
      await attempt('2468').expect(200);
    });

    it('el dueño no puede desactivarse ni resetear su contraseña desde el panel', async () => {
      const path = `/usuarios/${a.dueno.id}`;
      await call(dueno, 'patch', path, { isActive: false }).expect(403);
      await call(dueno, 'put', `${path}/password`, { password: 'OtraClave1' }).expect(403);
      await call(dueno, 'patch', path, { name: 'Ana' }).expect(200);
    });

    it('un cajero solo con PIN no puede pasar a encargado', async () => {
      const created = await call(dueno, 'post', '/usuarios', {
        name: 'X',
        role: 'CAJERO',
        pin: PIN,
      }).expect(201);
      const path = `/usuarios/${(created.body as Usuario).id}`;
      await call(dueno, 'patch', path, { role: 'ENCARGADO' }).expect(400);
    });
  });
});
