import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  CobroQrSchema,
  PosStatusSchema,
  VentaSchema,
  VentaSummarySchema,
  type CobroQr,
  type CreateVentaInput,
} from '@codelabs-pos/shared';
import { SecretBox } from '../src/common/secret-box';
import { loadEnv } from '../src/config/env';
import { CobrosPendientesService } from '../src/pagos/cobros-pendientes.service';
import { connectTestAccount } from '../src/pagos/connect-test-account';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createScenario, createTestApp, http, login, PIN } from './app';
import { resetDb } from './db';
import { FakeMp, signNotification } from './fake-mp';

type Method = 'get' | 'post' | 'patch';
type Scenario = Awaited<ReturnType<typeof createScenario>>;

const PRICE = 123450;
const SECRET = 'secreto-del-webhook';

describe('Cobro con QR de Mercado Pago (e2e)', () => {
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
  let alfajor: string;
  let turnoId: string;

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
    await connect(a);
    alfajor = await addProducto(dueno);
    const { body } = await call(cajero, 'post', '/turnos', { initialCashCents: 0 }).expect(201);
    turnoId = PosStatusSchema.parse(body).turno?.id ?? '';
  });

  const call = (bearer: string, method: Method, path: string, body?: object) =>
    http(app)[method](path).set('Authorization', bearer).send(body);
  const message = (response: { body: unknown }) => (response.body as { message: string }).message;
  const connect = ({ comercio }: Scenario, accessToken = FakeMp.TOKEN, mpUserId = '777') =>
    connectTestAccount(prisma, new SecretBox(loadEnv()), {
      comercioId: comercio.id,
      accessToken,
      mpUserId,
      apiUrl,
    });
  const addProducto = async (bearer: string) => {
    const data = { name: 'Alfajor', priceCents: PRICE };
    return (await call(bearer, 'post', '/productos', data).expect(201)).body.id as string;
  };
  const bodyOf = (changes: Partial<CreateVentaInput> = {}): CreateVentaInput => ({
    requestId: randomUUID(),
    items: [{ productoId: alfajor, quantity: '1', unitPriceCents: PRICE }],
    payments: [{ method: 'QR', amountCents: PRICE }],
    ...changes,
  });
  const start = async (body = bodyOf(), bearer = cajero): Promise<CobroQr> =>
    CobroQrSchema.parse((await call(bearer, 'post', '/pagos/qr', body).expect(201)).body);
  const get = async (id: string, bearer = cajero): Promise<CobroQr> =>
    CobroQrSchema.parse((await call(bearer, 'get', `/pagos/qr/${id}`).expect(200)).body);
  const cancel = (id: string, bearer = cajero) => call(bearer, 'post', `/pagos/qr/${id}/cancelar`);
  const notify = (orderId: string, secret = SECRET) => {
    const { path, headers } = signNotification(orderId, secret);
    return http(app)
      .post(path)
      .set(headers)
      .send({ type: 'order', data: { id: orderId } });
  };
  /** Como si hubiera pasado el tiempo mínimo entre consultas. */
  const allowCheck = () =>
    prisma.cobroQr.updateMany({ data: { checkedAt: new Date(Date.now() - 60_000) } });
  const expire = () =>
    prisma.cobroQr.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
  const runPending = () => app.get(CobrosPendientesService).runPending();
  const close = (bearer: string) =>
    call(bearer, 'post', '/turnos/cerrar', { turnoId, countedCashCents: 0 });
  const stock = async () =>
    (await prisma.stock.findFirst({ where: { productoId: alfajor } }))?.quantity.toNumber() ?? 0;

  it('conectar guarda el token cifrado y habilita el QR en cada caja', async () => {
    const cuenta = await prisma.cuentaMercadoPago.findFirstOrThrow();
    expect(cuenta.accessToken).not.toContain(FakeMp.TOKEN);
    expect(mp.stores).toEqual([{ externalId: a.sucursal.id.replaceAll('-', ''), userId: '777' }]);
    expect((await call(cajero, 'get', '/pos/estado')).body.isQrAutomatic).toBe(true);
    expect((await call(duenoB, 'get', '/pos/estado')).body.isQrAutomatic).toBe(false);

    // Repetirlo no crea nada de más; con otra cuenta hay que crear todo de nuevo.
    await connect(a);
    expect(mp.stores).toHaveLength(1);
    expect(mp.pos).toHaveLength(1);
    mp.pos = [];
    await connect(a, FakeMp.TOKEN, '888');
    expect(mp.stores).toHaveLength(2);
    expect(mp.pos).toHaveLength(1);
  });

  it('muestra el QR sin guardar la venta, y el aviso la confirma', async () => {
    const cobro = await start();
    expect(cobro).toMatchObject({
      status: 'PENDIENTE',
      amountCents: PRICE,
      qrData: `QR-${mp.last.id}`,
      isTest: true,
      venta: null,
    });
    expect(cobro.secondsLeft).toBeGreaterThan(290);
    expect(mp.last).toMatchObject({ total_amount: '1234.50', external_reference: cobro.id });
    expect(await prisma.venta.count()).toBe(0);
    expect(await stock()).toBe(0);

    // Un aviso sin el pago hecho no alcanza.
    await notify(mp.last.id).expect(200);
    expect(await prisma.venta.count()).toBe(0);

    mp.last.status = 'processed';
    await notify(mp.last.id).expect(200);
    const paid = await get(cobro.id);
    expect(paid).toMatchObject({
      status: 'PAGADO',
      venta: {
        number: 1,
        totalCents: PRICE,
        qr: 'CONFIRMADO',
        userName: a.cajero.name,
        payments: [{ method: 'QR', amountCents: PRICE }],
      },
    });
    expect(await stock()).toBe(-1);
    expect(await prisma.movimientoCaja.count({ where: { turnoId, method: 'QR' } })).toBe(1);
  });

  it('sin aviso, lo confirma la consulta de la caja, sin pedir de más', async () => {
    const cobro = await start();
    mp.last.status = 'processed';
    expect((await get(cobro.id)).status).toBe('PENDIENTE');
    expect(mp.count('get')).toBe(0);
    await allowCheck();
    const answers = await Promise.all([get(cobro.id), get(cobro.id), get(cobro.id)]);
    expect(mp.count('get')).toBe(1);
    expect(answers.some(({ status }) => status === 'PAGADO')).toBe(true);
  });

  it('sin caja mirando, lo confirma la tarea en segundo plano', async () => {
    const cobro = await start();
    mp.last.status = 'processed';
    await allowCheck();
    await runPending();
    expect((await get(cobro.id)).venta?.number).toBe(1);
  });

  it('avisos repetidos y simultáneos guardan una sola venta', async () => {
    const cobro = await start();
    mp.last.status = 'processed';
    await allowCheck();
    await Promise.all([
      notify(mp.last.id).expect(200),
      notify(mp.last.id).expect(200),
      runPending(),
      get(cobro.id),
    ]);
    await notify(mp.last.id).expect(200);
    expect(await prisma.venta.count()).toBe(1);
    expect(await stock()).toBe(-1);
  });

  it('rechaza avisos sin firma o con otra firma, y no consulta nada', async () => {
    await start();
    mp.last.status = 'processed';
    await notify(mp.last.id, 'otra-clave').expect(401);
    await http(app)
      .post(`/pagos/mercado-pago/webhook?data.id=${mp.last.id}&type=order`)
      .expect(401);
    expect(mp.count('get')).toBe(0);
    expect(await prisma.venta.count()).toBe(0);
    // Una order que no es nuestra se acepta y se ignora.
    await notify('ORDDEOTROSISTEMA').expect(200);
  });

  it('un importe o una referencia que no coinciden no crean la venta', async () => {
    const cobro = await start();
    Object.assign(mp.last, { status: 'processed', total_amount: '1.00' });
    await notify(mp.last.id).expect(200);
    expect(await get(cobro.id)).toMatchObject({ status: 'PARA_RESOLVER', venta: null });

    const other = await start();
    Object.assign(mp.last, { status: 'processed', external_reference: randomUUID() });
    await notify(mp.last.id).expect(200);
    expect(await get(other.id)).toMatchObject({ status: 'PARA_RESOLVER', venta: null });
    expect(await prisma.venta.count()).toBe(0);
  });

  it('en un pago combinado, el QR lleva solo su parte', async () => {
    const cobro = await start(
      bodyOf({
        payments: [
          { method: 'EFECTIVO', amountCents: 50000 },
          { method: 'QR', amountCents: PRICE - 40000 },
        ],
      }),
    );
    expect(mp.last.total_amount).toBe('834.50');
    mp.last.status = 'processed';
    await notify(mp.last.id).expect(200);
    const { venta } = await get(cobro.id);
    expect(venta).toMatchObject({ totalCents: PRICE, changeCents: 10000 });
    expect(venta?.payments).toHaveLength(2);
  });

  it('un cambio de precio después de mostrar el QR no afecta lo que se cobró', async () => {
    const cobro = await start();
    await call(dueno, 'patch', `/productos/${alfajor}`, {
      priceCents: PRICE * 2,
      isActive: false,
    }).expect(200);
    mp.last.status = 'processed';
    await notify(mp.last.id).expect(200);
    expect((await get(cobro.id)).venta).toMatchObject({ totalCents: PRICE });
  });

  it('controla la venta antes de mostrar el QR', async () => {
    const items = [{ productoId: alfajor, quantity: '1', unitPriceCents: 1 }];
    await call(cajero, 'post', '/pagos/qr', bodyOf({ items })).expect(409);
    const payments = [{ method: 'EFECTIVO' as const, amountCents: PRICE }];
    await call(cajero, 'post', '/pagos/qr', bodyOf({ payments })).expect(400);
    const discount = { type: 'PERCENT' as const, value: 50 };
    const half = [{ method: 'QR' as const, amountCents: PRICE / 2 }];
    await call(cajero, 'post', '/pagos/qr', bodyOf({ discount, payments: half })).expect(403);
    expect(mp.count('create')).toBe(0);
    expect(await prisma.cobroQr.count()).toBe(0);
  });

  it('repetir el pedido devuelve el mismo cobro', async () => {
    const body = bodyOf();
    const first = await start(body);
    expect((await start(body)).id).toBe(first.id);
    const twice = bodyOf();
    const [x, y] = await Promise.all([start(twice), start(twice)]);
    expect(x.id).toBe(y.id);
    expect(mp.orders).toHaveLength(2);
  });

  it('si se pierde la respuesta al crear la order, la repite sin duplicar', async () => {
    mp.fail('create', 'LOST_ANSWER');
    expect((await start()).qrData).toBe(`QR-${mp.last.id}`);
    expect(mp.orders).toHaveLength(1);
  });

  it('si Mercado Pago no responde o rechaza, avisa y deja cobrar de otra forma', async () => {
    mp.fail('create', 'NO_ANSWER', 2);
    const down = await call(cajero, 'post', '/pagos/qr', bodyOf()).expect(409);
    expect(message(down)).toMatch(/no responde/);
    mp.fail('create', { status: 400, code: 'property_value' });
    const rejected = await call(cajero, 'post', '/pagos/qr', bodyOf()).expect(409);
    expect(message(rejected)).toMatch(/property_value/);
    mp.fail('create', { status: 401, code: 'unauthorized' });
    const auth = await call(cajero, 'post', '/pagos/qr', bodyOf()).expect(409);
    expect(message(auth)).toMatch(/volver a conectarla/);
    expect(await prisma.cobroQr.count({ where: { status: 'CANCELADO' } })).toBe(3);

    const manual = await call(cajero, 'post', '/ventas', bodyOf()).expect(201);
    expect(VentaSchema.parse(manual.body).qr).toBe('MANUAL');
    const list = VentaSummarySchema.array().parse((await call(cajero, 'get', '/ventas')).body);
    expect(list.map(({ qr }) => qr)).toEqual(['MANUAL']);
    await close(cajero).expect(200);
  });

  it('cancelar y vencer no dejan venta', async () => {
    const cobro = await start();
    expect((await cancel(cobro.id).expect(200)).body.status).toBe('CANCELADO');
    expect(mp.last.status).toBe('canceled');
    expect((await cancel(cobro.id).expect(200)).body.status).toBe('CANCELADO');

    const other = await start();
    mp.last.status = 'expired';
    await notify(mp.last.id).expect(200);
    expect((await get(other.id)).status).toBe('VENCIDO');
    expect(await prisma.venta.count()).toBe(0);
  });

  it('si el cliente pagó justo antes de cancelar, vale el pago', async () => {
    const cobro = await start();
    mp.last.status = 'processed';
    const { body } = await cancel(cobro.id).expect(200);
    expect(CobroQrSchema.parse(body)).toMatchObject({ status: 'PAGADO', venta: { number: 1 } });
  });

  it('no cancela con el pago en curso ni si Mercado Pago no contesta', async () => {
    const cobro = await start();
    mp.last.isLocked = true;
    expect(message(await cancel(cobro.id).expect(409))).toMatch(/está pagando/);
    mp.last.isLocked = false;
    mp.fail('cancel', 'NO_ANSWER');
    expect(message(await cancel(cobro.id).expect(409))).toMatch(/no responde/);
    expect((await get(cobro.id)).status).toBe('PENDIENTE');
    // Se canceló, pero la respuesta se perdió.
    mp.fail('cancel', 'LOST_ANSWER');
    expect((await cancel(cobro.id).expect(200)).body.status).toBe('CANCELADO');
  });

  it('la caja no cierra con un cobro sin terminar', async () => {
    const cobro = await start();
    for (const bearer of [cajero, dueno]) await close(bearer).expect(409);
    // Venció y no se pudo confirmar: solo un encargado cierra igual.
    await expire();
    expect(message(await close(cajero).expect(409))).toMatch(/encargado/);
    await close(encargado).expect(200);

    // Si al final el pago entró, no se pierde: queda para resolver.
    mp.last.status = 'processed';
    await notify(mp.last.id).expect(200);
    expect(await get(cobro.id)).toMatchObject({
      status: 'PARA_RESOLVER',
      error: 'El pago llegó con la caja ya cerrada.',
      venta: null,
    });
    expect(await prisma.venta.count()).toBe(0);
  });

  it('un cobro que quedó a medio crear se descarta solo', async () => {
    const cobro = await start();
    await prisma.cobroQr.updateMany({
      data: { orderId: null, qrData: null, createdAt: new Date(Date.now() - 120_000) },
    });
    await runPending();
    expect((await get(cobro.id)).status).toBe('CANCELADO');
  });

  it('crea la factura junto con la venta', async () => {
    await prisma.datosFiscales.create({
      data: {
        comercioId: a.comercio.id,
        cuit: '20123456786',
        legalName: 'Kiosco',
        ivaCondition: 'MONOTRIBUTO',
        grossIncome: 'Exento',
        activityStart: new Date('2020-01-01'),
        isEnabled: true,
      },
    });
    await prisma.sucursal.update({ where: { id: a.sucursal.id }, data: { salesPoint: 1 } });
    const cobro = await start();
    expect(await prisma.comprobante.count()).toBe(0);
    mp.last.status = 'processed';
    await notify(mp.last.id).expect(200);
    expect((await get(cobro.id)).venta?.factura).toMatchObject({ kind: 'FACTURA' });
  });

  it('con PIN se cobra, y la venta queda a nombre de quien mostró el QR', async () => {
    await call(dueno, 'post', '/auth/pin', { usuarioId: a.cajero.id, pin: PIN }).expect(200);
    const cobro = await start(bodyOf(), dueno);
    mp.last.status = 'processed';
    await notify(mp.last.id).expect(200);
    expect((await get(cobro.id, dueno)).venta?.userName).toBe(a.cajero.name);
  });

  it('exige sesión, turno abierto y Mercado Pago conectado', async () => {
    await http(app).post('/pagos/qr').send(bodyOf()).expect(401);
    await http(app).get(`/pagos/qr/${randomUUID()}`).expect(401);
    await http(app).post(`/pagos/qr/${randomUUID()}/cancelar`).expect(401);
    await close(cajero).expect(200);
    expect(message(await call(cajero, 'post', '/pagos/qr', bodyOf()).expect(409))).toMatch(
      /cerrada/,
    );
  });

  it('otro comercio no ve, no cancela ni confirma el cobro, y no usa la cuenta ajena', async () => {
    const body = bodyOf();
    const cobro = await start(body);
    await call(duenoB, 'get', `/pagos/qr/${cobro.id}`).expect(404);
    await cancel(cobro.id, duenoB).expect(404);
    expect(mp.last.status).toBe('created');

    await call(duenoB, 'post', '/turnos', { initialCashCents: 0 }).expect(201);
    const productoId = await addProducto(duenoB);
    const items = [{ productoId, quantity: '1', unitPriceCents: PRICE }];
    const own = bodyOf({ items });
    expect(message(await call(duenoB, 'post', '/pagos/qr', own).expect(409))).toMatch(
      /no tiene Mercado Pago/,
    );
    // Conectado, tampoco vende productos ajenos ni recibe el cobro del otro por su requestId.
    await connect(b, FakeMp.TOKEN, '999');
    await call(duenoB, 'post', '/pagos/qr', bodyOf()).expect(404);
    const propio = await start({ ...own, requestId: body.requestId }, duenoB);
    expect(propio.id).not.toBe(cobro.id);

    mp.last.status = 'processed';
    await notify(mp.last.id).expect(200);
    const ventas = await prisma.venta.findMany();
    expect(ventas.map(({ comercioId }) => comercioId)).toEqual([b.comercio.id]);
    expect((await get(cobro.id)).status).toBe('PENDIENTE');
  });
});
