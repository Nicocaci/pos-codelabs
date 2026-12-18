import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type {
  Arqueo,
  CashMovement,
  Cierre,
  CierreDetail,
  PosStatus,
  Producto,
  TurnoSummary,
  Venta,
} from '@codelabs-pos/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { createScenario, createTestApp, http, login, PIN } from './app';
import { resetDb } from './db';

type Method = 'get' | 'post' | 'patch';

describe('Caja (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let a: Awaited<ReturnType<typeof createScenario>>;
  let b: Awaited<ReturnType<typeof createScenario>>;
  let dueno: string;
  let encargado: string;
  let cajero: string;
  let duenoB: string;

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
    duenoB = (await login(app, b.dueno.email)).bearer;
  });
  afterAll(() => app.close());

  const call = (bearer: string, method: Method, path: string, body?: object) =>
    http(app)[method](path).set('Authorization', bearer).send(body);

  /** Abre la caja y devuelve el id del turno. */
  const open = async (initialCashCents = 500000, bearer = cajero) => {
    const response = await call(bearer, 'post', '/turnos', { initialCashCents }).expect(201);
    return (response.body as PosStatus).turno?.id ?? '';
  };
  const summary = async (bearer = dueno) =>
    (await call(bearer, 'get', '/turnos/actual').expect(200)).body as TurnoSummary;
  const movement = (type: 'INGRESO' | 'RETIRO', amountCents: number, changes: object = {}) => ({
    requestId: randomUUID(),
    type,
    amountCents,
    reason: 'Cambio',
    ...changes,
  });
  const move = (bearer: string, body: object) => call(bearer, 'post', '/turnos/movimientos', body);
  const moved = async (bearer: string, body: object) =>
    (await move(bearer, body).expect(201)).body as CashMovement;
  const close = (bearer: string, turnoId: string, countedCashCents: number, changes: object = {}) =>
    call(bearer, 'post', '/turnos/cerrar', { turnoId, countedCashCents, ...changes });
  const sell = async (method: 'EFECTIVO' | 'QR', bearer = cajero) => {
    const admin = bearer === duenoB ? duenoB : dueno;
    const producto = (
      await call(admin, 'post', '/productos', { name: 'Alfajor', priceCents: 100000 }).expect(201)
    ).body as Producto;
    const body = {
      requestId: randomUUID(),
      items: [{ productoId: producto.id, quantity: '1', unitPriceCents: 100000 }],
      payments: [{ method, amountCents: 100000 }],
    };
    return (await call(bearer, 'post', '/ventas', body).expect(201)).body as Venta;
  };
  const cierres = async (query = '', bearer = dueno) =>
    (await call(bearer, 'get', `/cierres${query}`).expect(200)).body as Cierre[];

  it.each<[Method, string]>([
    ['get', '/turnos/movimientos'],
    ['post', '/turnos/movimientos'],
    ['post', '/turnos/movimientos/:id/anular'],
    ['post', '/turnos/arqueos'],
    ['get', '/cierres'],
    ['get', '/cierres/:id'],
  ])('%s %s exige sesión', async (method, path) => {
    await http(app)[method](path.replace(':id', a.comercio.id)).expect(401);
  });

  describe('ingresos y retiros', () => {
    it('cambian el efectivo esperado sin mezclarse con las ventas', async () => {
      await open();
      await sell('EFECTIVO');
      await moved(cajero, movement('INGRESO', 200000));
      await moved(encargado, movement('RETIRO', 300000, { reason: 'Pago a proveedor' }));
      expect(await summary()).toMatchObject({
        expectedCashCents: 500000,
        incomeCents: 200000,
        withdrawalCents: 300000,
        salesCount: 1,
        totals: [{ method: 'EFECTIVO', amountCents: 100000 }],
      });
      const list = await call(cajero, 'get', '/turnos/movimientos').expect(200);
      expect(list.body).toMatchObject([
        {
          type: 'RETIRO',
          amountCents: 300000,
          reason: 'Pago a proveedor',
          userName: a.encargado.name,
          voided: null,
        },
        { type: 'INGRESO', amountCents: 200000, userName: a.cajero.name },
      ]);
    });

    it('retirar y anular es del encargado o el dueño, también con su PIN', async () => {
      await open();
      const ingreso = await moved(cajero, movement('INGRESO', 1000));
      const voidPath = `/turnos/movimientos/${ingreso.id}/anular`;
      await move(cajero, movement('RETIRO', 1000)).expect(403);
      await call(cajero, 'post', voidPath, { reason: 'x' }).expect(403);

      await call(cajero, 'post', '/auth/pin', { usuarioId: a.encargado.id, pin: PIN }).expect(200);
      expect((await moved(cajero, movement('RETIRO', 1000))).userName).toBe(a.encargado.name);
      await call(cajero, 'post', voidPath, { reason: 'x' }).expect(200);
    });

    it('valida importe y motivo, y con la caja cerrada no registra', async () => {
      await move(dueno, movement('INGRESO', 1000)).expect(409);
      await call(dueno, 'get', '/turnos/movimientos').expect(409);
      await open();
      for (const changes of [{ amountCents: 0 }, { amountCents: -5 }, { amountCents: 1.5 }]) {
        await move(dueno, movement('RETIRO', 1, changes)).expect(400);
      }
      await move(dueno, movement('INGRESO', 1, { reason: ' ' })).expect(400);
      await move(dueno, movement('INGRESO', 1, { type: 'VENTA' })).expect(400);
      expect(await prisma.movimientoCaja.count()).toBe(0);
    });

    it('no deja retirar más de lo que debería haber, ni con retiros simultáneos', async () => {
      await open(100000);
      await sell('QR');
      await move(dueno, movement('RETIRO', 100001)).expect(409);
      const responses = await Promise.all(
        [dueno, encargado, dueno].map((bearer) => move(bearer, movement('RETIRO', 60000))),
      );
      expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect((await summary()).expectedCashCents).toBe(40000);
    });

    it('repetir un pedido no lo registra dos veces, ni a la vez ni con la caja cerrada', async () => {
      const turnoId = await open();
      const body = movement('RETIRO', 1000);
      const responses = await Promise.all([1, 2, 3].map(() => move(dueno, body)));
      expect(responses.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(new Set(responses.map((r) => (r.body as CashMovement).id)).size).toBe(1);
      await close(dueno, turnoId, 0).expect(200);
      await move(dueno, body).expect(201);
      expect(await prisma.movimientoCaja.count()).toBe(1);
    });

    it('anular deja el original con motivo y usuario, una sola vez', async () => {
      await open(0);
      const ingreso = await moved(dueno, movement('INGRESO', 5000));
      const retiro = await moved(dueno, movement('RETIRO', 3000));
      const path = (id: string) => `/turnos/movimientos/${id}/anular`;
      await call(dueno, 'post', path(retiro.id), { reason: '' }).expect(400);
      // Quedan $ 20 en la caja: devolver los $ 50 del ingreso la dejaría en negativo.
      await call(dueno, 'post', path(ingreso.id), { reason: 'x' }).expect(409);

      const responses = await Promise.all(
        [dueno, encargado].map((bearer) =>
          call(bearer, 'post', path(retiro.id), { reason: 'Error de carga' }),
        ),
      );
      expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
      const voided = responses.find((r) => r.status === 200)?.body as CashMovement;
      expect(voided).toMatchObject({ amountCents: 3000, voided: { reason: 'Error de carga' } });
      await call(dueno, 'post', path(ingreso.id), { reason: 'x' }).expect(200);
      expect(await summary()).toMatchObject({
        expectedCashCents: 0,
        incomeCents: 0,
        withdrawalCents: 0,
      });
      expect(await prisma.movimientoCaja.count()).toBe(4);
    });
  });

  describe('arqueos y cierre', () => {
    const bills = [
      { value: 2000, count: 2 },
      { value: 100, count: 3 },
    ];

    it('el cajero cuenta a ciegas y ve la diferencia recién al cerrar', async () => {
      const turnoId = await open();
      await sell('EFECTIVO');
      await sell('QR');
      const blind = await summary(cajero);
      expect(blind.expectedCashCents).toBeNull();
      expect(blind.totals).toEqual([{ method: 'QR', amountCents: 100000 }]);
      expect((await summary(encargado)).expectedCashCents).toBe(600000);

      const body = { turnoId, countedCashCents: 590000 };
      const own = await call(cajero, 'post', '/turnos/arqueos', body).expect(201);
      expect((own.body as Arqueo).expectedCashCents).toBeNull();
      expect((await summary(cajero)).arqueos[0]?.expectedCashCents).toBeNull();
      const other = await call(encargado, 'post', '/turnos/arqueos', body).expect(201);
      expect((other.body as Arqueo).expectedCashCents).toBe(600000);

      const closed = await close(cajero, turnoId, 590000).expect(200);
      expect(closed.body).toMatchObject({ expectedCashCents: 600000, countedCashCents: 590000 });
    });

    it('guarda los billetes, la observación y los arqueos parciales', async () => {
      const turnoId = await open(430050);
      const count = { turnoId, countedCashCents: 430050, bills };
      await call(dueno, 'post', '/turnos/arqueos', { turnoId, countedCashCents: 1 }).expect(201);
      const closed = await close(dueno, turnoId, 430050, { ...count, note: ' Todo bien ' });
      expect(closed.status).toBe(200);
      expect(closed.body).toMatchObject({
        closingNote: 'Todo bien',
        arqueos: [
          { type: 'PARCIAL', countedCashCents: 1, expectedCashCents: 430050, bills: null },
          { type: 'CIERRE', countedCashCents: 430050, expectedCashCents: 430050, bills },
        ],
      });
      await call(dueno, 'post', '/turnos/arqueos', count).expect(409);
    });

    it('rechaza conteos que no cierran, sin guardar nada', async () => {
      const turnoId = await open();
      for (const invalid of [
        { countedCashCents: 429999, bills },
        { countedCashCents: 900000, bills: [{ value: 3000, count: 1 }] },
        { countedCashCents: 900000, bills: [bills[0], bills[0]] },
        { countedCashCents: 900000, bills: [{ value: 2000, count: -1 }] },
        { countedCashCents: -1 },
      ]) {
        await call(dueno, 'post', '/turnos/arqueos', { turnoId, ...invalid }).expect(400);
        await call(dueno, 'post', '/turnos/cerrar', { turnoId, ...invalid }).expect(400);
      }
      expect(await prisma.arqueo.count()).toBe(0);
    });

    it('cerrar mientras se retira no deja retiros fuera del cierre', async () => {
      const turnoId = await open(100000);
      const [closed, ...moves] = await Promise.all([
        close(dueno, turnoId, 0),
        ...Array.from({ length: 6 }, () => move(encargado, movement('RETIRO', 1000))),
      ]);
      expect(closed.status).toBe(200);
      const count = moves.filter((r) => r.status === 201).length;
      expect(moves.every((r) => r.status === 201 || r.status === 409)).toBe(true);
      expect(closed.body).toMatchObject({
        withdrawalCents: count * 1000,
        expectedCashCents: 100000 - count * 1000,
      });
      const saved = await prisma.turnoCaja.findUniqueOrThrow({ where: { id: turnoId } });
      expect(Number(saved.expectedCashCents)).toBe(100000 - count * 1000);
      expect(await prisma.movimientoCaja.count()).toBe(count);
    });
  });

  describe('historial de cierres', () => {
    /** Guarda un turno ya cerrado a la hora indicada. */
    const closedAt = async (iso: string, sucursalId = a.sucursal.id) => {
      const caja = await prisma.caja.findFirstOrThrow({ where: { sucursalId } });
      const { id } = await prisma.turnoCaja.create({
        data: {
          comercioId: a.comercio.id,
          sucursalId,
          cajaId: caja.id,
          openedById: a.dueno.id,
          openedAt: new Date(new Date(iso).getTime() - 8 * 60 * 60 * 1000),
          initialCashCents: 1000,
          closedAt: new Date(iso),
          closedById: a.dueno.id,
          expectedCashCents: 1000,
          countedCashCents: 900,
        },
      });
      return { id, cajaId: caja.id };
    };

    it('es solo para dueño y encargado con contraseña', async () => {
      const { id } = await closedAt('2026-12-18T15:00:00Z');
      for (const path of ['/cierres', `/cierres/${id}`]) {
        await call(cajero, 'get', path).expect(403);
        await call(encargado, 'get', path).expect(200);
      }
      await call(cajero, 'post', '/auth/pin', { usuarioId: a.dueno.id, pin: PIN });
      await call(cajero, 'get', '/cierres').expect(403);
    });

    it('muestra el detalle completo, y no los turnos abiertos', async () => {
      const turnoId = await open();
      const venta = await sell('EFECTIVO');
      await call(dueno, 'post', `/ventas/${venta.id}/anular`, { reason: 'Error' }).expect(200);
      await moved(dueno, movement('RETIRO', 1000));
      expect(await cierres()).toEqual([]);
      await call(dueno, 'get', `/cierres/${turnoId}`).expect(404);

      await close(cajero, turnoId, 499000, { note: 'Ok' }).expect(200);
      expect(await cierres()).toMatchObject([
        {
          id: turnoId,
          closedByName: a.cajero.name,
          expectedCashCents: 499000,
          countedCashCents: 499000,
          closingNote: 'Ok',
        },
      ]);
      const detail = (await call(dueno, 'get', `/cierres/${turnoId}`).expect(200))
        .body as CierreDetail;
      expect(detail).toMatchObject({
        withdrawalCents: 1000,
        voidedCount: 1,
        movements: [{ type: 'RETIRO' }],
        arqueos: [{ type: 'CIERRE' }],
        voidedSales: [{ number: 1, voided: { reason: 'Error' } }],
      });
    });

    it('un turno que cruza la medianoche cuenta en el día de Argentina en que cerró', async () => {
      // 23:30 del 17, y 00:30 del 18 (abierto el 17): en UTC las dos son del 18.
      const before = await closedAt('2026-12-18T02:30:00Z');
      const after = await closedAt('2026-12-18T03:30:00Z');
      const ids = async (query: string) => (await cierres(query)).map(({ id }) => id);
      expect(await ids('?from=2026-12-17&to=2026-12-17')).toEqual([before.id]);
      expect(await ids('?from=2026-12-18&to=2026-12-18')).toEqual([after.id]);
      expect(await ids('?from=2026-12-17')).toEqual([after.id, before.id]);
      expect(await ids('?to=2026-12-16')).toEqual([]);
      expect(await ids(`?after=${after.id}`)).toEqual([before.id]);
      await call(dueno, 'get', '/cierres?from=18/12/2026').expect(400);
    });

    it('un encargado con sucursal asignada solo ve la suya', async () => {
      const centro = await call(dueno, 'post', '/sucursales', { name: 'Centro' }).expect(201);
      const sucursalId = (centro.body as { id: string }).id;
      const casa = await closedAt('2026-12-18T15:00:00Z');
      const otra = await closedAt('2026-12-18T16:00:00Z', sucursalId);
      expect(await cierres()).toHaveLength(2);
      expect(await cierres(`?sucursalId=${sucursalId}`)).toMatchObject([{ id: otra.id }]);
      expect(await cierres(`?cajaId=${casa.cajaId}`)).toMatchObject([{ id: casa.id }]);

      await prisma.usuario.update({
        where: { id: a.encargado.id },
        data: { sucursalId: a.sucursal.id },
      });
      expect(await cierres('', encargado)).toMatchObject([{ id: casa.id }]);
      expect(await cierres(`?sucursalId=${sucursalId}`, encargado)).toEqual([]);
      await call(encargado, 'get', `/cierres/${otra.id}`).expect(404);
    });
  });

  it('otro comercio no ve ni toca movimientos, arqueos ni cierres', async () => {
    const turnoB = await open(500000, duenoB);
    const body = movement('INGRESO', 1000);
    const ajeno = await moved(duenoB, body);
    await open(0);

    await call(dueno, 'post', `/turnos/movimientos/${ajeno.id}/anular`, { reason: 'x' }).expect(
      404,
    );
    await call(dueno, 'post', '/turnos/arqueos', { turnoId: turnoB, countedCashCents: 0 }).expect(
      409,
    );
    expect((await call(dueno, 'get', '/turnos/movimientos').expect(200)).body).toEqual([]);
    // El mismo identificador en otro comercio no choca ni devuelve el ajeno.
    expect((await moved(dueno, body)).id).not.toBe(ajeno.id);

    await close(duenoB, turnoB, 501000).expect(200);
    const [cierreB] = await cierres('', duenoB);
    expect(cierreB?.id).toBe(turnoB);
    expect(await cierres()).toEqual([]);
    expect(await cierres(`?after=${turnoB}`)).toEqual([]);
    const { cajaId, sucursalId } = await prisma.turnoCaja.findUniqueOrThrow({
      where: { id: turnoB },
    });
    expect(await cierres(`?cajaId=${cajaId}`)).toEqual([]);
    expect(await cierres(`?sucursalId=${sucursalId}`)).toEqual([]);
    await call(dueno, 'get', `/cierres/${turnoB}`).expect(404);
  });
});
