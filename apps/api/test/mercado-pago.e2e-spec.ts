import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  CobroEnCursoSchema,
  CobroQrSchema,
  ConexionMpSchema,
  PagoParaResolverSchema,
  PosStatusSchema,
  VentaSchema,
  VentaSummarySchema,
  type CobroQr,
  type ConexionMp,
  type MpLocation,
  type Venta,
} from '@codelabs-pos/shared';
import { SecretBox } from '../src/common/secret-box';
import { loadEnv } from '../src/config/env';
import { CobrosPendientesService } from '../src/pagos/cobros-pendientes.service';
import { connectTestAccount } from '../src/pagos/connect-test-account';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createScenario, createTestApp, http, login, PIN } from './app';
import { resetDb } from './db';
import { FakeMp, signNotification } from './fake-mp';

type Method = 'get' | 'post' | 'put';
type Scenario = Awaited<ReturnType<typeof createScenario>>;

const PRICE = 100000;
const LOCATION: MpLocation = {
  street: 'Calle 7',
  number: '1000',
  state: 'Buenos Aires',
  city: 'La Plata',
  latitude: -34.9187,
  longitude: -57.9553,
};

describe('Cuenta de Mercado Pago, devoluciones y pagos para resolver (e2e)', () => {
  const mp = new FakeMp();
  let apiUrl: string;
  let app: INestApplication;
  let prisma: PrismaService;
  let a: Scenario;
  let b: Scenario;
  let dueno: string;
  let encargado: string;
  let cajero: string;
  let duenoB: string;

  beforeAll(async () => {
    apiUrl = await mp.start();
    ({ app, prisma } = await createTestApp(undefined, apiUrl));
  });
  afterAll(async () => {
    await app.close();
    await mp.stop();
  });
  beforeEach(async () => {
    mp.reset();
    await resetDb(prisma);
    a = await createScenario(prisma, 'a');
    b = await createScenario(prisma, 'b');
    dueno = (await login(app, a.dueno.email)).bearer;
    encargado = (await login(app, a.encargado.email)).bearer;
    cajero = (await login(app, a.cajero.email)).bearer;
    duenoB = (await login(app, b.dueno.email)).bearer;
  });

  const call = (bearer: string, method: Method, path: string, body?: object) =>
    http(app)[method](path).set('Authorization', bearer).send(body);
  const message = (response: { body: unknown }) => (response.body as { message: string }).message;
  const runPending = () => app.get(CobrosPendientesService).runPending();

  describe('conexión', () => {
    const get = async (bearer = dueno): Promise<ConexionMp> =>
      ConexionMpSchema.parse((await call(bearer, 'get', '/pagos/mercado-pago').expect(200)).body);
    /** Va a Mercado Pago y vuelve con los datos de la dirección. */
    const start = async (bearer = dueno) => {
      const { body } = await call(bearer, 'post', '/pagos/mercado-pago/conectar').expect(200);
      const url = new URL((body as { url: string }).url);
      mp.challenge = url.searchParams.get('code_challenge') ?? '';
      return { url, state: url.searchParams.get('state') ?? '' };
    };
    const authorize = (state: string, bearer = dueno) =>
      call(bearer, 'post', '/pagos/mercado-pago/autorizar', { code: 'TG-codigo', state });
    const connect = async () => authorize((await start()).state).expect(200);
    const setLocation = (id: string, location: object = LOCATION, bearer = dueno) =>
      call(bearer, 'put', `/pagos/mercado-pago/sucursales/${id}`, location);

    it('el dueño autoriza, carga la dirección y la caja queda con QR automático', async () => {
      expect(await get()).toMatchObject({ isAvailable: true, account: null });
      const { url, state } = await start();
      expect(url.origin).toBe('https://auth.mercadopago.com');
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        client_id: '1234',
        response_type: 'code',
        code_challenge_method: 'S256',
        redirect_uri: 'https://pos.test/admin/mercado-pago/autorizar',
      });
      const { body } = await authorize(state).expect(200);
      expect(ConexionMpSchema.parse(body).account).toEqual({
        mpUserId: '777',
        isTest: true,
        problem: null,
      });
      // Las orders con QR no aceptan credenciales de tipo TEST.
      expect(mp.tokenRequests[0]).not.toHaveProperty('test_token');
      const cuenta = await prisma.cuentaMercadoPago.findFirstOrThrow();
      expect(JSON.stringify(cuenta)).not.toMatch(/APP_USR|TG-/);

      const saved = ConexionMpSchema.parse((await setLocation(a.sucursal.id).expect(200)).body);
      expect(saved.sucursales).toMatchObject([
        { isReady: true, location: LOCATION, cajas: [{ isReady: true }] },
      ]);
      expect((await call(cajero, 'get', '/pos/estado')).body.isQrAutomatic).toBe(true);
      await setLocation(a.sucursal.id).expect(409);
    });

    it('el código sirve una vez, vence y no sirve en otro comercio', async () => {
      const { state } = await start();
      await start(duenoB);
      await authorize(state, duenoB).expect(409);
      await authorize('otro').expect(409);
      const { state: fresh } = await start();
      await authorize(fresh).expect(200);
      await authorize(fresh).expect(409);

      const { state: old } = await start();
      await prisma.pedidoConexionMp.updateMany({ data: { expiresAt: new Date(0) } });
      await authorize(old).expect(409);
      expect((await get(duenoB)).account).toBeNull();
      expect(await prisma.cuentaMercadoPago.count()).toBe(1);
    });

    it('si Mercado Pago rechaza el código, no conecta nada', async () => {
      const { state } = await start();
      mp.fail('token', { status: 400, code: 'invalid_grant' });
      await authorize(state).expect(409);
      expect((await get()).account).toBeNull();
    });

    it('fuera de producción no acepta una cuenta real', async () => {
      mp.sellerTags = ['normal'];
      expect(message(await authorize((await start()).state).expect(409))).toMatch(/es real/);
      expect(await prisma.cuentaMercadoPago.count()).toBe(0);
    });

    it('una ciudad que no existe se rechaza y se puede corregir', async () => {
      await connect();
      const wrong = { ...LOCATION, city: 'Ciudad Inventada' };
      expect(message(await setLocation(a.sucursal.id, wrong).expect(400))).toMatch(/ciudad/);
      expect((await get()).sucursales[0]).toMatchObject({ isReady: false, location: null });
      await setLocation(a.sucursal.id, { ...LOCATION, latitude: 40 }).expect(400);
      await setLocation(a.sucursal.id).expect(200);
      const cities = await call(
        dueno,
        'get',
        `/pagos/mercado-pago/ciudades?provincia=${encodeURIComponent('Buenos Aires')}`,
      ).expect(200);
      expect(cities.body).toEqual(['La Plata', 'Berisso']);
    });

    it('si se pierde la respuesta al crear la sucursal, usa la que quedó creada', async () => {
      await connect();
      mp.fail('store', 'LOST_ANSWER');
      await setLocation(a.sucursal.id).expect(200);
      expect(mp.stores).toHaveLength(1);
      expect((await get()).sucursales[0]?.isReady).toBe(true);
    });

    it('una caja nueva se crea sola en Mercado Pago', async () => {
      await connect();
      await setLocation(a.sucursal.id).expect(200);
      await call(dueno, 'post', '/cajas', { sucursalId: a.sucursal.id, name: 'Caja 2 (patio)' });
      expect((await get()).sucursales[0]?.cajas.map(({ isReady }) => isReady)).toEqual([
        true,
        false,
      ]);
      await runPending();
      expect((await get()).sucursales[0]?.cajas.every(({ isReady }) => isReady)).toBe(true);
    });

    it('renueva el token antes de que venza, y avisa si no puede', async () => {
      await connect();
      const before = await prisma.cuentaMercadoPago.findFirstOrThrow();
      await runPending();
      expect(mp.count('token')).toBe(1);

      const due = () => prisma.cuentaMercadoPago.updateMany({ data: { renewAt: new Date(0) } });
      await due();
      await runPending();
      const after = await prisma.cuentaMercadoPago.findFirstOrThrow();
      expect(after.accessToken).not.toBe(before.accessToken);
      expect(after.refreshToken).not.toBe(before.refreshToken);
      expect(after.renewAt?.getTime()).toBeGreaterThan(Date.now() + 100 * 86_400_000);

      // Sin respuesta se reintenta más tarde; un rechazo lo tiene que ver el dueño.
      await due();
      mp.fail('token', 'NO_ANSWER');
      await runPending();
      expect((await get()).account?.problem).toBeNull();
      await due();
      mp.fail('token', { status: 400, code: 'invalid_grant' });
      await runPending();
      expect((await get()).account?.problem).toMatch(/Volvé a conectar/);
      await connect();
      expect((await get()).account?.problem).toBeNull();
    });

    it('desconectar vuelve al QR manual; reconectar no duplica, y otra cuenta empieza de cero', async () => {
      await connect();
      await setLocation(a.sucursal.id).expect(200);
      await call(dueno, 'post', '/pagos/mercado-pago/desconectar').expect(200);
      expect((await get()).account).toBeNull();
      expect((await call(cajero, 'get', '/pos/estado')).body.isQrAutomatic).toBe(false);

      await connect();
      expect((await call(cajero, 'get', '/pos/estado')).body.isQrAutomatic).toBe(true);
      expect(mp.stores).toHaveLength(1);

      mp.sellerId = 888;
      mp.stores = [];
      mp.pos = [];
      await connect();
      expect(mp.stores).toMatchObject([{ userId: '888' }]);
      expect(mp.pos).toHaveLength(1);
    });

    it('solo el dueño, con sesión y sobre lo suyo', async () => {
      await http(app).get('/pagos/mercado-pago').expect(401);
      for (const bearer of [encargado, cajero]) {
        await call(bearer, 'get', '/pagos/mercado-pago').expect(403);
        await call(bearer, 'post', '/pagos/mercado-pago/conectar').expect(403);
        await call(bearer, 'post', '/pagos/mercado-pago/autorizar', {}).expect(403);
        await call(bearer, 'post', '/pagos/mercado-pago/desconectar').expect(403);
        await call(bearer, 'get', '/pagos/mercado-pago/ciudades?provincia=Salta').expect(403);
        await setLocation(a.sucursal.id, LOCATION, bearer).expect(403);
      }
      await connect();
      await setLocation(a.sucursal.id, LOCATION, duenoB).expect(404);
      await call(duenoB, 'post', '/pagos/mercado-pago/desconectar').expect(200);
      expect((await get()).account).not.toBeNull();
    });
  });

  describe('con cobros', () => {
    let turnoId: string;
    let productoId: string;

    beforeEach(async () => {
      await connectTestAccount(prisma, new SecretBox(loadEnv()), {
        comercioId: a.comercio.id,
        accessToken: FakeMp.TOKEN,
        mpUserId: '777',
        apiUrl,
      });
      const producto = { name: 'Alfajor', priceCents: PRICE };
      productoId = (await call(dueno, 'post', '/productos', producto).expect(201)).body.id;
      turnoId = await open();
    });

    const open = async () => {
      const { body } = await call(cajero, 'post', '/turnos', { initialCashCents: 0 }).expect(201);
      return PosStatusSchema.parse(body).turno?.id ?? '';
    };
    const close = () =>
      call(encargado, 'post', '/turnos/cerrar', { turnoId, countedCashCents: 0 }).expect(200);
    const show = async (): Promise<CobroQr> => {
      const { body } = await call(cajero, 'post', '/pagos/qr', {
        requestId: randomUUID(),
        items: [{ productoId, quantity: '1', unitPriceCents: PRICE }],
        payments: [{ method: 'QR', amountCents: PRICE }],
      }).expect(201);
      return CobroQrSchema.parse(body);
    };
    const notify = () => {
      const { path, headers } = signNotification(mp.last.id, 'secreto-del-webhook');
      return http(app).post(path).set(headers).expect(200);
    };
    const pay = async (): Promise<Venta> => {
      const { id } = await show();
      mp.last.status = 'processed';
      await notify();
      const { body } = await call(cajero, 'get', `/pagos/qr/${id}`).expect(200);
      return VentaSchema.parse(CobroQrSchema.parse(body).venta);
    };
    const voidVenta = async (id: string, bearer = encargado): Promise<Venta> =>
      VentaSchema.parse(
        (await call(bearer, 'post', `/ventas/${id}/anular`, { reason: 'Error' }).expect(200)).body,
      );
    const list = async (bearer = dueno) =>
      PagoParaResolverSchema.array().parse(
        (await call(bearer, 'get', '/pagos/para-resolver').expect(200)).body,
      );
    const act = (id: string, action: string, bearer = dueno, body = {}) =>
      call(bearer, 'post', `/pagos/para-resolver/${id}/${action}`, body);
    /** El pago entra con la caja ya cerrada. */
    const payAfterClosing = async (): Promise<string> => {
      const { id } = await show();
      await prisma.cobroQr.updateMany({ data: { expiresAt: new Date(0) } });
      await close();
      mp.last.status = 'processed';
      await notify();
      return id;
    };
    const allowRetry = () => prisma.cobroQr.updateMany({ data: { refundTriedAt: new Date(0) } });

    it('al reabrir la caja aparece el cobro en curso, solo en esa caja', async () => {
      const inProgress = async (bearer = cajero) =>
        CobroEnCursoSchema.parse((await call(bearer, 'get', '/pagos/qr').expect(200)).body).cobro;
      expect(await inProgress()).toBeNull();
      const { id, qrData } = await show();
      expect(await inProgress()).toMatchObject({ id, qrData, status: 'PENDIENTE' });
      expect(await inProgress(duenoB)).toBeNull();
      await http(app).get('/pagos/qr').expect(401);
      mp.last.status = 'processed';
      await notify();
      expect(await inProgress()).toBeNull();
    });

    it('anular devuelve el pago; el QR manual y el cajero, no', async () => {
      const venta = await pay();
      await call(cajero, 'post', `/ventas/${venta.id}/anular`, { reason: 'x' }).expect(403);
      expect(mp.last.status).toBe('processed');
      const voided = await voidVenta(venta.id);
      expect(voided.devolucion).toEqual({ status: 'HECHA', error: null });
      expect(mp.last.status).toBe('refunded');
      expect(await list()).toEqual([]);

      const manual = await call(cajero, 'post', '/ventas', {
        requestId: randomUUID(),
        items: [{ productoId, quantity: '1', unitPriceCents: PRICE }],
        payments: [{ method: 'QR', amountCents: PRICE }],
      }).expect(201);
      expect((await voidVenta(VentaSchema.parse(manual.body).id)).devolucion).toBeNull();
      expect(mp.count('refund')).toBe(1);
    });

    it('un encargado con su PIN también anula y devuelve', async () => {
      const venta = await pay();
      await prisma.usuario.update({
        where: { id: a.encargado.id },
        data: {
          pinHash: (await prisma.usuario.findFirstOrThrow({ where: { id: a.cajero.id } })).pinHash,
        },
      });
      await call(cajero, 'post', '/auth/pin', { usuarioId: a.encargado.id, pin: PIN }).expect(200);
      expect((await voidVenta(venta.id, cajero)).devolucion?.status).toBe('HECHA');
    });

    it('el aviso de Mercado Pago confirma la devolución que estaba en proceso', async () => {
      const venta = await pay();
      mp.fail('refund', 'LOST_ANSWER');
      expect((await voidVenta(venta.id)).devolucion?.status).toBe('PENDIENTE');
      await notify();
      expect(await list()).toEqual([]);
      expect(await prisma.cobroQr.findFirstOrThrow()).toMatchObject({ refundStatus: 'HECHA' });
      expect(mp.count('refund')).toBe(1);
    });

    it.each(['NO_ANSWER', 'LOST_ANSWER'] as const)(
      'si la respuesta se pierde (%s), la devolución se retoma sola y una sola vez',
      async (fault) => {
        const venta = await pay();
        mp.fail('refund', fault);
        expect((await voidVenta(venta.id)).devolucion?.status).toBe('PENDIENTE');
        expect(await list()).toMatchObject([{ kind: 'DEVOLUCION', ventaNumber: venta.number }]);
        await runPending();
        expect(mp.count('refund')).toBe(1);
        await allowRetry();
        await runPending();
        const [summary] = VentaSummarySchema.array().parse(
          (await call(cajero, 'get', '/ventas')).body,
        );
        expect(summary?.devolucion?.status).toBe('HECHA');
        expect(mp.last.status).toBe('refunded');
        expect(mp.count('refund')).toBe(fault === 'NO_ANSWER' ? 2 : 1);
        expect(await list()).toEqual([]);
      },
    );

    it('sin dinero en la cuenta queda para resolver y se reintenta a mano', async () => {
      const venta = await pay();
      mp.fail('refund', { status: 428, code: 'insufficient_money_for_refund' }, 2);
      expect((await voidVenta(venta.id)).devolucion).toMatchObject({
        status: 'FALLIDA',
        error: 'No hay dinero suficiente en la cuenta de Mercado Pago.',
      });
      const [pago] = await list(encargado);
      expect(pago).toMatchObject({ kind: 'DEVOLUCION', refundStatus: 'FALLIDA' });
      const id = pago?.id ?? '';
      await runPending();
      expect(mp.count('refund')).toBe(1);
      await act(id, 'guardar-venta').expect(409);
      expect((await act(id, 'devolver', encargado).expect(200)).body).toHaveLength(1);
      expect((await act(id, 'devolver', encargado).expect(200)).body).toEqual([]);
      expect(mp.last.status).toBe('refunded');
      await act(id, 'devolver').expect(404);
    });

    it('un pago con la caja cerrada se guarda como venta en el turno siguiente', async () => {
      const id = await payAfterClosing();
      expect(await list()).toMatchObject([
        { id, kind: 'PAGO_SIN_VENTA', amountCents: PRICE, items: [{ name: 'Alfajor' }] },
      ]);
      expect(message(await act(id, 'guardar-venta').expect(409))).toMatch(/abrí primero/);
      const next = await open();
      expect((await act(id, 'guardar-venta', encargado).expect(200)).body).toEqual([]);
      const venta = await prisma.venta.findFirstOrThrow();
      expect(venta).toMatchObject({ turnoId: next, usuarioId: a.cajero.id, totalCents: PRICE });
      expect((await prisma.stock.findFirstOrThrow()).quantity.toNumber()).toBe(-1);
      expect(mp.last.status).toBe('processed');
      // Ya es una venta como cualquiera: anularla devuelve el pago.
      expect((await voidVenta(venta.id)).devolucion?.status).toBe('HECHA');
    });

    it('si dos personas lo resuelven a la vez, gana una sola', async () => {
      const id = await payAfterClosing();
      await open();
      const answers = await Promise.all([act(id, 'guardar-venta'), act(id, 'devolver')]);
      expect(answers.map(({ status }) => status).filter((status) => status === 200)).toHaveLength(
        1,
      );
      if (answers[0]?.status === 200) {
        expect(await prisma.venta.count()).toBe(1);
        expect(mp.last.status).toBe('processed');
      } else {
        expect(await prisma.venta.count()).toBe(0);
        expect(mp.last.status).toBe('refunded');
      }
      expect(await list()).toEqual([]);
    });

    it('un pago con otro importe no se guarda como venta, pero se devuelve', async () => {
      const { id } = await show();
      Object.assign(mp.last, { status: 'processed', total_amount: '1.00' });
      await notify();
      expect(message(await act(id, 'guardar-venta').expect(409))).toMatch(/importe/);
      expect((await act(id, 'devolver').expect(200)).body).toEqual([]);
      expect(await prisma.cobroQr.findFirstOrThrow()).toMatchObject({
        refundStatus: 'HECHA',
        resolvedById: a.dueno.id,
      });
    });

    it('se puede marcar como resuelto a mano, con lo que se hizo', async () => {
      const id = await payAfterClosing();
      await act(id, 'resuelto', dueno, { reason: '' }).expect(400);
      const note = { reason: 'Se lo devolví en efectivo' };
      expect((await act(id, 'resuelto', dueno, note).expect(200)).body).toEqual([]);
      expect(await prisma.cobroQr.findFirstOrThrow()).toMatchObject({
        resolution: note.reason,
        resolvedById: a.dueno.id,
        refundStatus: null,
      });
      await act(id, 'devolver').expect(404);
      expect(mp.count('refund')).toBe(0);
    });

    it('no se cambia de cuenta con un cobro en curso, salvo que haya quedado trabado', async () => {
      await show();
      await call(dueno, 'post', '/pagos/mercado-pago/desconectar').expect(409);
      await call(dueno, 'post', '/pagos/mercado-pago/conectar').expect(409);
      await prisma.cobroQr.updateMany({ data: { expiresAt: new Date(Date.now() - 600_000) } });
      await call(dueno, 'post', '/pagos/mercado-pago/conectar').expect(200);
    });

    it('otro comercio, otra sucursal y el cajero no ven ni resuelven', async () => {
      const id = await payAfterClosing();
      expect(await list(duenoB)).toEqual([]);
      await http(app).get('/pagos/para-resolver').expect(401);
      await call(cajero, 'get', '/pagos/para-resolver').expect(403);
      const reason = { reason: 'x' };
      for (const action of ['guardar-venta', 'devolver', 'resuelto']) {
        await act(id, action, duenoB, reason).expect(404);
        await act(id, action, cajero, reason).expect(403);
      }
      const other = await prisma.sucursal.create({
        data: { comercioId: a.comercio.id, name: 'Otra' },
      });
      await prisma.usuario.update({
        where: { id: a.encargado.id },
        data: { sucursalId: other.id },
      });
      const bearer = (await login(app, a.encargado.email)).bearer;
      expect(await list(bearer)).toEqual([]);
      await act(id, 'devolver', bearer).expect(404);
      expect(mp.last.status).toBe('processed');
      expect(await list()).toHaveLength(1);
    });
  });
});
