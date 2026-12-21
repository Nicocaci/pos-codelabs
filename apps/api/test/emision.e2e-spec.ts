import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  ComprobanteRowSchema,
  dayOf,
  ResumenComprobantesSchema,
  VentaSchema,
  type CreateVentaInput,
  type Venta,
} from '@codelabs-pos/shared';
import { EmisionService } from '../src/facturacion/emision.service';
import { child, children, text } from '../src/facturacion/arca/soap';
import { ReintentosService } from '../src/facturacion/reintentos.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import { createScenario, createTestApp, http, login, PIN } from './app';
import { signCsr } from './arca-ca';
import { resetDb } from './db';
import { FakeArca } from './fake-arca';

type Method = 'get' | 'post' | 'patch' | 'put';
type Scenario = Awaited<ReturnType<typeof createScenario>>;

const DATOS = {
  cuit: '20-12345678-6',
  legalName: 'Kiosco Ñandú S.A.',
  ivaCondition: 'RESPONSABLE_INSCRIPTO',
  grossIncome: '901-123456-7',
  activityStart: '2020-03-01',
  environment: 'HOMOLOGACION',
};
const DAY = 86_400_000;

describe('Emisión de comprobantes (e2e)', () => {
  const arca = new FakeArca();
  let app: INestApplication;
  let prisma: PrismaService;
  let endpoints: Awaited<ReturnType<FakeArca['start']>>;
  let a: Scenario;
  let b: Scenario;
  let dueno: string;
  let encargado: string;
  let cajero: string;
  let duenoB: string;
  let alfajor: string;

  beforeAll(async () => {
    endpoints = await arca.start();
    ({ app, prisma } = await createTestApp(endpoints));
  });
  afterAll(async () => {
    await app.close();
    await arca.stop();
  });
  beforeEach(async () => {
    arca.reset();
    await resetDb(prisma);
    a = await createScenario(prisma, 'a');
    b = await createScenario(prisma, 'b');
    dueno = (await login(app, a.dueno.email)).bearer;
    encargado = (await login(app, a.encargado.email)).bearer;
    cajero = (await login(app, a.cajero.email)).bearer;
    duenoB = (await login(app, b.dueno.email)).bearer;
    alfajor = await addProducto();
    await call(cajero, 'post', '/turnos', { initialCashCents: 0 }).expect(201);
  });
  afterEach(() => settle());

  const call = (bearer: string, method: Method, path: string, body?: object) =>
    http(app)[method](path).set('Authorization', bearer).send(body);
  const message = (response: { body: unknown }) => (response.body as { message: string }).message;
  const addProducto = async (body: object = {}, bearer = dueno) => {
    const data = { name: 'Alfajor', priceCents: 100000, ...body };
    return (await call(bearer, 'post', '/productos', data).expect(201)).body.id as string;
  };

  /** Espera a que termine la emisión en curso del comercio. */
  const settle = (scenario = a) => app.get(EmisionService).run(scenario.comercio.id);
  /** Como si ya hubiera pasado el tiempo de espera. */
  const retryNow = async () => {
    await prisma.datosFiscales.updateMany({ data: { retryAt: null } });
    await app.get(ReintentosService).runPending();
  };

  const configure = async (bearer = dueno, scenario = a, datos: object = {}) => {
    await call(bearer, 'put', '/facturacion/datos', { ...DATOS, ...datos }).expect(200);
    const { body } = await call(bearer, 'post', '/facturacion/certificado/pedido').expect(200);
    const certificate = signCsr(body.csr);
    await call(bearer, 'post', '/facturacion/certificado', { certificate }).expect(200);
    const sucursal = { salesPoint: 3, address: 'Corrientes 1234, CABA' };
    await call(bearer, 'patch', `/sucursales/${scenario.sucursal.id}`, sucursal).expect(200);
  };
  const enable = async (datos: object = {}) => {
    await configure(dueno, a, datos);
    await call(dueno, 'put', '/facturacion/estado', { isEnabled: true }).expect(200);
  };

  const ventaOf = (changes: Partial<CreateVentaInput> = {}): CreateVentaInput => ({
    requestId: randomUUID(),
    items: [{ productoId: alfajor, quantity: '1', unitPriceCents: 100000 }],
    payments: [{ method: 'EFECTIVO', amountCents: 100000 }],
    ...changes,
  });
  const sell = async (changes: Partial<CreateVentaInput> = {}): Promise<Venta> =>
    VentaSchema.parse((await call(cajero, 'post', '/ventas', ventaOf(changes)).expect(201)).body);
  const get = async ({ id }: Venta): Promise<Venta> =>
    VentaSchema.parse((await call(cajero, 'get', `/ventas/${id}`).expect(200)).body);
  const voidSale = ({ id }: Venta) =>
    call(dueno, 'post', `/ventas/${id}/anular`, { reason: 'Se arrepintió' }).expect(200);
  const summary = async (bearer = dueno) =>
    ResumenComprobantesSchema.parse(
      (await call(bearer, 'get', '/facturacion/resumen').expect(200)).body,
    );
  const list = async (query = '', bearer = dueno) =>
    ComprobanteRowSchema.array().parse(
      (await call(bearer, 'get', `/facturacion/comprobantes${query}`).expect(200)).body,
    );

  describe('activación', () => {
    it('sin activar, las ventas no se facturan ni se llama a ARCA', async () => {
      await configure();
      const venta = await sell();
      await settle();
      expect(venta.factura).toBeNull();
      expect(arca.calls).toEqual([]);
      expect((await call(cajero, 'get', '/pos/estado')).body.isInvoicing).toBe(false);
    });

    it('pide certificado, punto de venta y dirección', async () => {
      const turnOn = () => call(dueno, 'put', '/facturacion/estado', { isEnabled: true });
      expect(message(await turnOn().expect(409))).toContain('datos fiscales');
      await call(dueno, 'put', '/facturacion/datos', DATOS).expect(200);
      expect(message(await turnOn().expect(409))).toContain('certificado');
      const { body } = await call(dueno, 'post', '/facturacion/certificado/pedido').expect(200);
      const certificate = signCsr(body.csr);
      await call(dueno, 'post', '/facturacion/certificado', { certificate }).expect(200);
      expect(message(await turnOn().expect(409))).toContain('punto de venta');
      const path = `/sucursales/${a.sucursal.id}`;
      await call(dueno, 'patch', path, { salesPoint: 3 }).expect(200);
      expect(message(await turnOn().expect(409))).toContain('dirección');
      await call(dueno, 'patch', path, { address: 'Corrientes 1234' }).expect(200);
      expect((await turnOn().expect(200)).body.isEnabled).toBe(true);
      expect((await call(cajero, 'get', '/pos/estado')).body.isInvoicing).toBe(true);
    });

    it('solo el dueño activa y prueba; el cajero no ve los comprobantes', async () => {
      await configure();
      for (const bearer of [encargado, cajero]) {
        await call(bearer, 'put', '/facturacion/estado', { isEnabled: true }).expect(403);
        await call(bearer, 'post', '/facturacion/probar').expect(403);
      }
      for (const path of ['/facturacion/comprobantes', '/facturacion/resumen']) {
        await call(cajero, 'get', path).expect(403);
        await call(encargado, 'get', path).expect(200);
      }
      await call(cajero, 'post', '/facturacion/reintentar').expect(403);
      const retry = `/facturacion/comprobantes/${randomUUID()}/reintentar`;
      await call(cajero, 'post', retry, {}).expect(403);
    });

    it('pasar a producción cancela lo de prueba y apaga la facturación', async () => {
      await enable();
      arca.fail('loginCms', 'NO_ANSWER');
      const venta = await sell();
      await settle();
      const datos = { ...DATOS, environment: 'PRODUCCION' };
      const { body } = await call(dueno, 'put', '/facturacion/datos', datos).expect(200);
      expect(body).toMatchObject({ isEnabled: false, certificate: null });
      expect((await get(venta)).factura?.status).toBe('CANCELADO');
    });

    it('no vuelve a prueba si quedan facturas reales sin emitir', async () => {
      await enable({ environment: 'PRODUCCION' });
      arca.fail('loginCms', 'NO_ANSWER');
      const venta = await sell();
      await settle();
      expect(venta.factura?.isTest).toBe(false);
      await call(dueno, 'put', '/facturacion/datos', DATOS).expect(409);
      await retryNow();
      expect((await get(venta)).factura?.status).toBe('AUTORIZADO');
      await call(dueno, 'put', '/facturacion/datos', DATOS).expect(200);
    });
  });

  describe('prueba de conexión', () => {
    it('muestra la numeración y no emite nada', async () => {
      await configure();
      const { body } = await call(dueno, 'post', '/facturacion/probar').expect(200);
      expect(body).toEqual([{ sucursalName: 'Casa central', salesPoint: 3, lastNumber: 0 }]);
      expect(arca.vouchers).toHaveLength(0);
    });

    it('explica si falta la autorización, el punto de venta o si ARCA no responde', async () => {
      await configure();
      const test = () => call(dueno, 'post', '/facturacion/probar');
      arca.fail('loginCms', { fault: 'ns1:coe.notAuthorized' });
      expect(message(await test().expect(409))).toContain('wsfe');
      arca.fail('loginCms', 'HTML');
      expect(message(await test().expect(409))).toContain('ARCA no responde');
      arca.salesPoints = ['9'];
      expect(message(await test().expect(409))).toContain('Punto de venta');
    });
  });

  describe('facturas', () => {
    it('emite una factura B con el IVA por alícuota y el descuento repartido', async () => {
      await enable();
      const leche = await addProducto({ name: 'Leche', priceCents: 99999, ivaRate: 1050 });
      const venta = await sell({
        items: [
          { productoId: alfajor, quantity: '3', unitPriceCents: 100000 },
          { productoId: leche, quantity: '1', unitPriceCents: 99999 },
        ],
        discount: { type: 'AMOUNT', value: 30000 },
        payments: [{ method: 'QR', amountCents: 369999 }],
      });
      expect(venta.factura).toMatchObject({ status: 'PENDIENTE', isDelayed: false });
      await settle();

      const { factura, notaCredito } = await get(venta);
      expect(notaCredito).toBeNull();
      expect(factura).toMatchObject({
        status: 'AUTORIZADO',
        isTest: true,
        customer: null,
        authorization: {
          letter: 'B',
          salesPoint: 3,
          number: 1,
          issueDate: dayOf(new Date()),
          cae: '70000000000001',
          caeExpiresAt: '2099-12-31',
          issuer: {
            cuit: '20123456786',
            legalName: 'Kiosco Ñandú S.A.',
            address: 'Corrientes 1234, CABA',
            activityStart: '2020-03-01',
          },
        },
      });
      const [voucher] = arca.vouchers;
      const lines = children(child(voucher?.detail ?? {}, 'Iva'), 'AlicIva');
      expect(lines.map((line) => text(line, 'Id'))).toEqual(['4', '5']);
      const iva = lines.reduce((sum, line) => sum + Number(text(line, 'Importe')), 0);
      expect(factura?.authorization?.ivaCents).toBe(Math.round(iva * 100));

      const url = new URL(factura?.authorization?.qrUrl ?? '');
      const qr = JSON.parse(Buffer.from(url.searchParams.get('p') ?? '', 'base64').toString());
      expect(qr).toEqual({
        ver: 1,
        fecha: dayOf(new Date()),
        cuit: 20123456786,
        ptoVta: 3,
        tipoCmp: 6,
        nroCmp: 1,
        importe: 3699.99,
        moneda: 'PES',
        ctz: 1,
        tipoDocRec: 99,
        nroDocRec: 0,
        tipoCodAut: 'E',
        codAut: 70000000000001,
      });
    });

    it('un monotributista emite factura C, sin discriminar IVA', async () => {
      await enable({ ivaCondition: 'MONOTRIBUTO' });
      const venta = await sell();
      await settle();
      expect((await get(venta)).factura?.authorization).toMatchObject({ letter: 'C', ivaCents: 0 });
      expect(arca.vouchers[0]?.type).toBe('11');
    });

    it('varias ventas a la vez salen con números seguidos y un solo acceso', async () => {
      await enable();
      const ventas = await Promise.all(Array.from({ length: 8 }, () => sell()));
      await settle();
      const saved = await Promise.all(ventas.map(get));
      const numbers = saved.map(({ factura }) => factura?.authorization?.number ?? 0);
      expect(numbers.sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(arca.count('loginCms')).toBe(1);
    });

    it('repetir el cobro no emite otra factura', async () => {
      await enable();
      const body = ventaOf();
      await Promise.all([1, 2, 3].map(() => call(cajero, 'post', '/ventas', body).expect(201)));
      await settle();
      expect(arca.vouchers).toHaveLength(1);
    });

    it('dos servidores a la vez no duplican ni saltean', async () => {
      await enable();
      await prisma.datosFiscales.updateMany({ data: { retryAt: new Date(Date.now() + DAY) } });
      for (let i = 0; i < 4; i += 1) await sell();
      await prisma.datosFiscales.updateMany({ data: { retryAt: null } });
      const second = await createTestApp(endpoints);
      try {
        await Promise.all(
          [app, second.app].map((server) => server.get(ReintentosService).runPending()),
        );
      } finally {
        await second.app.close();
      }
      expect(arca.vouchers.map(({ number }) => number)).toEqual([1, 2, 3, 4]);
      expect((await summary()).pendingCount).toBe(0);
    });

    it('desde $ 10.000.000 exige el documento y lo informa', async () => {
      await enable();
      const tv = await addProducto({ name: 'TV', priceCents: 1_000_000_000 });
      const changes = {
        items: [{ productoId: tv, quantity: '1', unitPriceCents: 1_000_000_000 }],
        payments: [{ method: 'DEBITO' as const, amountCents: 1_000_000_000 }],
      };
      const rejected = await call(cajero, 'post', '/ventas', ventaOf(changes)).expect(409);
      expect(message(rejected)).toContain('documento');
      expect(await prisma.venta.count()).toBe(0);

      const venta = await sell({ ...changes, customer: { type: 'DNI', number: '30.123.456' } });
      await settle();
      const { factura } = await get(venta);
      expect(factura?.customer).toEqual({ type: 'DNI', number: '30123456' });
      expect(arca.vouchers[0]).toMatchObject({ docType: '96', docNumber: '30123456' });
    });

    it('guarda la respuesta completa y el permiso cifrado', async () => {
      await enable();
      await sell();
      await settle();
      const row = await prisma.comprobante.findFirstOrThrow();
      expect(row.response).toContain('<CAE>70000000000001</CAE>');
      const credential = await prisma.credencialArca.findFirstOrThrow();
      expect(credential.accessTicket).toBeTruthy();
      expect(credential.accessTicket).not.toContain('TOKEN');
    });

    it('cambiar los datos fiscales no modifica lo emitido', async () => {
      await enable();
      const venta = await sell();
      await settle();
      await call(dueno, 'put', '/facturacion/datos', { ...DATOS, legalName: 'Otra' }).expect(200);
      expect((await get(venta)).factura?.authorization?.issuer.legalName).toBe('Kiosco Ñandú S.A.');
    });
  });

  describe('respuesta del CAE', () => {
    it.each(['FECAEDetResponse', 'FEDetResponse'] as const)(
      'lee el detalle como %s, sin tener que consultar después',
      async (tag) => {
        await enable();
        arca.detailTag = tag;
        const venta = await sell();
        await settle();
        expect((await get(venta)).factura?.authorization?.cae).toBe(arca.vouchers[0]?.cae);
        expect(arca.count('FECompConsultar')).toBe(0);
      },
    );

    it('lee el rechazo con cualquiera de las dos etiquetas', async () => {
      await enable();
      arca.detailTag = 'FEDetResponse';
      const venta = await sell({ customer: { type: 'DNI', number: '99999999' } });
      await settle();
      expect((await get(venta)).factura).toMatchObject({ status: 'RECHAZADO' });
    });
  });

  describe('cuando ARCA falla', () => {
    it('la venta se guarda igual y la factura sale en el reintento', async () => {
      await enable();
      arca.fail('loginCms', 'NO_ANSWER');
      const venta = await sell();
      await settle();
      expect((await get(venta)).factura).toMatchObject({ status: 'PENDIENTE', isDelayed: true });
      expect(await summary()).toMatchObject({
        pendingCount: 1,
        problem: { message: 'ARCA no responde.', isBlocked: false },
      });
      // Durante la espera no se insiste, aunque entren más ventas.
      const calls = arca.calls.length;
      await sell();
      await settle();
      await app.get(ReintentosService).runPending();
      expect(arca.calls).toHaveLength(calls);

      await retryNow();
      expect(arca.vouchers).toHaveLength(2);
      expect(await summary()).toMatchObject({ pendingCount: 0, problem: null });
    });

    it('si se pierde la respuesta, consulta enseguida y recupera el CAE sin facturar dos veces', async () => {
      await enable();
      arca.fail('FECAESolicitar', 'LOST_ANSWER');
      const first = await sell();
      await settle();
      expect((await get(first)).factura?.status).toBe('AUTORIZADO');
      expect(await summary()).toMatchObject({ pendingCount: 0, problem: null });
      expect(arca.vouchers).toHaveLength(1);
      await sell();
      await settle();
      expect(arca.vouchers).toHaveLength(2);
      expect((await get(first)).factura?.authorization).toMatchObject({
        number: 1,
        cae: arca.vouchers[0]?.cae,
        caeExpiresAt: '2099-12-31',
      });
      expect(arca.count('FECompConsultar')).toBe(1);
    });

    it('si la consulta inmediata tampoco responde, lo resuelve el reintento', async () => {
      await enable();
      arca.fail('FECAESolicitar', 'LOST_ANSWER');
      arca.fail('FECompConsultar', 'NO_ANSWER');
      const venta = await sell();
      await settle();
      expect((await get(venta)).factura?.status).toBe('PENDIENTE');
      await retryNow();
      expect((await get(venta)).factura?.authorization?.number).toBe(1);
      expect(arca.vouchers).toHaveLength(1);
      expect(arca.count('FECompConsultar')).toBe(2);
    });

    it('si el pedido nunca llegó, usa el mismo número', async () => {
      await enable();
      arca.fail('FECAESolicitar', 'NO_ANSWER');
      const venta = await sell();
      await settle();
      await retryNow();
      expect((await get(venta)).factura?.authorization?.number).toBe(1);
      expect(arca.vouchers).toHaveLength(1);
    });

    it('un error interno de ARCA se reintenta, también si se corta al consultar', async () => {
      await enable();
      arca.fail('FECAESolicitar', { error: 501 });
      arca.fail('FECompConsultar', 'HTML');
      const venta = await sell();
      await settle();
      expect((await get(venta)).factura?.status).toBe('PENDIENTE');
      await retryNow();
      expect((await get(venta)).factura?.authorization?.number).toBe(1);
      expect(arca.count('FECompConsultar')).toBe(2);
    });

    it('la espera entre reintentos crece hasta 10 minutos', async () => {
      await enable();
      arca.fail('loginCms', 'NO_ANSWER', 6);
      await sell();
      await settle();
      const waits: number[] = [];
      for (let i = 0; i < 6; i += 1) {
        const { retryAt } = await prisma.datosFiscales.findFirstOrThrow();
        waits.push(Math.round(((retryAt?.getTime() ?? 0) - Date.now()) / 60_000));
        await retryNow();
      }
      expect(waits).toEqual([1, 2, 4, 8, 10, 10]);
      expect(arca.vouchers).toHaveLength(1);
    });

    it('si falta un permiso se detiene y avisa, hasta que se corrige', async () => {
      await enable();
      arca.fail('loginCms', { fault: 'ns1:coe.notAuthorized' });
      const venta = await sell();
      await settle();
      expect((await summary()).problem).toMatchObject({ isBlocked: true });
      const calls = arca.calls.length;
      await retryNow();
      expect(arca.calls).toHaveLength(calls);
      await call(dueno, 'post', '/facturacion/probar').expect(200);
      await settle();
      expect((await get(venta)).factura?.status).toBe('AUTORIZADO');
      expect((await summary()).problem).toBeNull();
    });

    it('un punto de venta sin habilitar frena sin gastar el número', async () => {
      await enable();
      arca.salesPoints = ['9'];
      const venta = await sell();
      await settle();
      expect((await summary()).problem).toMatchObject({ isBlocked: true });
      arca.salesPoints = [];
      await call(encargado, 'post', '/facturacion/reintentar').expect(204);
      await settle();
      expect((await get(venta)).factura?.authorization?.number).toBe(1);
    });

    it('un rechazo no frena a los demás y se puede corregir el documento', async () => {
      await enable();
      const bad = await sell({ customer: { type: 'DNI', number: '99999999' } });
      const good = await sell();
      await settle();
      const { factura } = await get(bad);
      expect(factura).toMatchObject({ status: 'RECHAZADO', authorization: null });
      expect(factura?.error).toContain('10015');
      expect((await get(good)).factura?.authorization?.number).toBe(1);
      expect((await summary()).rejectedCount).toBe(1);

      const path = `/facturacion/comprobantes/${factura?.id}/reintentar`;
      const customer = { type: 'DNI', number: '30123456' };
      await call(encargado, 'post', path, { customer }).expect(204);
      await settle();
      expect((await get(bad)).factura?.authorization?.number).toBe(2);
      await call(encargado, 'post', path, {}).expect(409);
    });

    it('usa la fecha de la venta si ARCA la admite y la de hoy si ya es vieja', async () => {
      await enable();
      arca.fail('loginCms', 'NO_ANSWER');
      const recent = await sell();
      const today = await sell();
      await settle();
      const move = ({ id }: Venta, days: number) =>
        prisma.comprobante.updateMany({
          where: { ventaId: id },
          data: { createdAt: new Date(Date.now() - days * DAY) },
        });
      const issueDate = async (venta: Venta) =>
        (await get(venta)).factura?.authorization?.issueDate;
      await move(recent, 2);
      await retryNow();
      expect(await issueDate(recent)).toBe(dayOf(new Date(Date.now() - 2 * DAY)));
      expect(await issueDate(today)).toBe(dayOf(new Date()));

      // Ya salió uno con fecha de hoy: uno de ayer no puede llevar una fecha anterior.
      arca.fail('FECompUltimoAutorizado', 'NO_ANSWER');
      const late = await sell();
      const veryOld = await sell();
      await settle();
      await move(late, 1);
      await move(veryOld, 30);
      await retryNow();
      expect(await issueDate(late)).toBe(dayOf(new Date()));
      expect(await issueDate(veryOld)).toBe(dayOf(new Date()));
    });
  });

  describe('anulaciones', () => {
    it('anular una venta facturada emite la nota de crédito asociada', async () => {
      await enable();
      const venta = await sell();
      await settle();
      await voidSale(venta);
      await settle();
      const { factura, notaCredito } = await get(venta);
      expect(factura?.status).toBe('AUTORIZADO');
      expect(notaCredito).toMatchObject({
        kind: 'NOTA_CREDITO',
        status: 'AUTORIZADO',
        authorization: { letter: 'B', salesPoint: 3, number: 1 },
      });
      expect(arca.vouchers.map(({ type }) => type)).toEqual(['6', '8']);
      expect(arca.vouchers[1]?.total).toBe(1000);
    });

    it('la nota de crédito C también sale, aunque ya no se facture', async () => {
      await enable({ ivaCondition: 'MONOTRIBUTO' });
      const venta = await sell();
      await settle();
      await call(dueno, 'put', '/facturacion/estado', { isEnabled: false }).expect(200);
      await voidSale(venta);
      await settle();
      expect(arca.vouchers.map(({ type }) => type)).toEqual(['11', '13']);
    });

    it('si la factura no se pidió todavía, se cancela y no sale nada', async () => {
      await enable();
      arca.fail('loginCms', 'NO_ANSWER');
      const venta = await sell();
      await settle();
      await voidSale(venta);
      await retryNow();
      const { factura, notaCredito } = await get(venta);
      expect(factura?.status).toBe('CANCELADO');
      expect(notaCredito).toBeNull();
      expect(arca.vouchers).toHaveLength(0);
    });

    it('anular mientras se pide el CAE termina con factura y nota de crédito', async () => {
      await enable();
      const { arrived, release } = arca.hold('FECAESolicitar');
      const venta = await sell();
      await arrived;
      await voidSale(venta);
      release();
      await settle();
      expect(arca.vouchers.map(({ type }) => type)).toEqual(['6', '8']);
      expect((await get(venta)).notaCredito?.status).toBe('AUTORIZADO');
    });

    it('anular antes de que se asigne el número no factura', async () => {
      await enable();
      const { arrived, release } = arca.hold('FECompUltimoAutorizado');
      const venta = await sell();
      await arrived;
      await voidSale(venta);
      release();
      await settle();
      expect(arca.vouchers).toHaveLength(0);
      expect((await get(venta)).factura?.status).toBe('CANCELADO');
    });

    it.each([
      ['sí había salido: emite la nota', 'LOST_ANSWER', ['6', '8'], 'AUTORIZADO'],
      ['no había salido: cancela las dos', 'NO_ANSWER', [], 'CANCELADO'],
    ] as const)('anular sin saber si la factura salió, y %s', async (_, fault, types, status) => {
      await enable();
      arca.fail('FECAESolicitar', fault);
      const venta = await sell();
      await settle();
      await voidSale(venta);
      await retryNow();
      const { factura, notaCredito } = await get(venta);
      expect(arca.vouchers.map(({ type }) => type)).toEqual(types);
      expect([factura?.status, notaCredito?.status]).toEqual([status, status]);
    });

    it('con PIN de encargado en la caja también emite la nota', async () => {
      await enable();
      const venta = await sell();
      await settle();
      await call(cajero, 'post', '/auth/pin', { usuarioId: a.encargado.id, pin: PIN }).expect(200);
      await call(cajero, 'post', `/ventas/${venta.id}/anular`, { reason: 'Error' }).expect(200);
      await settle();
      expect(arca.vouchers).toHaveLength(2);
    });
  });

  describe('panel y aislamiento', () => {
    it('lista lo emitido y lo que falta, de lo más nuevo a lo más viejo', async () => {
      await enable();
      const first = await sell();
      await settle();
      arca.fail('FECompUltimoAutorizado', 'NO_ANSWER');
      await sell();
      await settle();
      const rows = await list();
      expect(rows.map(({ status, number }) => [status, number])).toEqual([
        ['PENDIENTE', null],
        ['AUTORIZADO', 'B 00003-00000001'],
      ]);
      expect(rows[1]).toMatchObject({ ventaNumber: first.number, sucursalName: 'Casa central' });
      expect(await list('?filter=SIN_EMITIR')).toHaveLength(1);
      expect(await list(`?after=${rows[0]?.id}`)).toEqual([rows[1]]);
    });

    it('un encargado con sucursal asignada ve solo la suya', async () => {
      await enable();
      arca.fail('loginCms', 'NO_ANSWER');
      const venta = await sell();
      await settle();
      const { body: other } = await call(dueno, 'post', '/sucursales', { name: 'Centro' });
      await prisma.usuario.update({
        where: { id: a.encargado.id },
        data: { sucursalId: other.id },
      });
      const { bearer } = await login(app, a.encargado.email);
      expect(await list('', bearer)).toEqual([]);
      expect((await summary(bearer)).pendingCount).toBe(0);
      const id = (await get(venta)).factura?.id;
      await call(bearer, 'post', `/facturacion/comprobantes/${id}/reintentar`, {}).expect(404);
      await call(bearer, 'get', `/ventas/${venta.id}/ticket`).expect(404);
    });

    it('el dueño y el encargado reimprimen con CAE, también con el turno cerrado', async () => {
      await enable();
      const venta = await sell();
      await settle();
      const turnoId = (await call(cajero, 'get', '/pos/estado').expect(200)).body.turno.id;
      await call(dueno, 'post', '/turnos/cerrar', { turnoId, countedCashCents: 100000 }).expect(
        200,
      );
      for (const bearer of [dueno, encargado]) {
        const ticket = VentaSchema.parse(
          (await call(bearer, 'get', `/ventas/${venta.id}/ticket`).expect(200)).body,
        );
        expect(ticket.factura?.authorization).toMatchObject({
          number: 1,
          cae: arca.vouchers[0]?.cae,
        });
        expect(ticket.items).toHaveLength(1);
      }
      await call(cajero, 'get', `/ventas/${venta.id}/ticket`).expect(403);
      const [row] = await list();
      expect(row?.ventaId).toBe(venta.id);
    });

    it('otro comercio no ve ni toca los comprobantes', async () => {
      await enable();
      const bad = await sell({ customer: { type: 'DNI', number: '99999999' } });
      await settle();
      expect(await list('', duenoB)).toEqual([]);
      expect(await summary(duenoB)).toMatchObject({ rejectedCount: 0, problem: null });
      const id = (await get(bad)).factura?.id;
      await call(duenoB, 'post', `/facturacion/comprobantes/${id}/reintentar`, {}).expect(404);
      await call(duenoB, 'get', `/facturacion/comprobantes?after=${id}`).expect(200, []);
      await call(duenoB, 'post', '/facturacion/reintentar').expect(204);
      await call(duenoB, 'get', `/ventas/${bad.id}/ticket`).expect(404);
      await call(duenoB, 'post', '/facturacion/probar').expect(409);
      await call(duenoB, 'put', '/facturacion/estado', { isEnabled: true }).expect(409);
      expect((await get(bad)).factura?.status).toBe('RECHAZADO');
    });

    it('cada comercio usa su propio certificado y su numeración', async () => {
      await enable();
      await configure(duenoB, b, { cuit: '33-69345023-9' });
      await call(duenoB, 'put', '/facturacion/estado', { isEnabled: true }).expect(200);
      arca.fail('loginCms', { fault: 'ns1:coe.notAuthorized' });
      await sell();
      await settle();
      const caramelo = await addProducto({}, duenoB);
      await call(duenoB, 'post', '/turnos', { initialCashCents: 0 }).expect(201);
      const items = [{ productoId: caramelo, quantity: '1', unitPriceCents: 100000 }];
      await call(duenoB, 'post', '/ventas', ventaOf({ items })).expect(201);
      await settle(b);
      expect((await summary()).problem?.isBlocked).toBe(true);
      expect((await summary(duenoB)).problem).toBeNull();
      expect((await list('', duenoB))[0]?.status).toBe('AUTORIZADO');
    });
  });
});
