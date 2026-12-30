import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type {
  Caja,
  CreateVentaInput,
  PosStatus,
  Producto,
  StockDetail,
  TurnoSummary,
  Venta,
  VentaSummary,
} from '@codelabs-pos/shared';
import { StockService } from '../src/catalogo/stock.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createScenario, createTestApp, http, login, PIN } from './app';
import { resetDb } from './db';

type Method = 'get' | 'post' | 'patch';

describe('Ventas y caja (e2e)', () => {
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
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app.close());

  const call = (bearer: string, method: Method, path: string, body?: object) =>
    http(app)[method](path).set('Authorization', bearer).send(body);
  const message = (response: { body: unknown }) => (response.body as { message: string }).message;

  const addProducto = async (body: object = {}, bearer = dueno) =>
    (
      await call(bearer, 'post', '/productos', {
        name: 'Alfajor',
        priceCents: 100000,
        ...body,
      }).expect(201)
    ).body as Producto;
  const status = async (bearer = cajero) =>
    (await call(bearer, 'get', '/pos/estado').expect(200)).body as PosStatus;
  const open = async (bearer = cajero, initialCashCents = 500000) =>
    (await call(bearer, 'post', '/turnos', { initialCashCents }).expect(201)).body as PosStatus;
  const summary = async (bearer = dueno) =>
    (await call(bearer, 'get', '/turnos/actual').expect(200)).body as TurnoSummary;
  const stockOf = async (id: string, bearer = dueno) =>
    (await call(bearer, 'get', `/productos/${id}/stock`).expect(200)).body as StockDetail;

  /** Venta de una unidad pagada justo en efectivo, salvo que se indique otra cosa. */
  const ventaOf = (
    producto: Producto,
    changes: Partial<CreateVentaInput> = {},
  ): CreateVentaInput => ({
    requestId: randomUUID(),
    items: [{ productoId: producto.id, quantity: '1', unitPriceCents: producto.priceCents }],
    payments: [{ method: 'EFECTIVO', amountCents: producto.priceCents }],
    ...changes,
  });
  const sell = (body: CreateVentaInput, bearer = cajero) => call(bearer, 'post', '/ventas', body);
  const sold = async (body: CreateVentaInput, bearer = cajero) =>
    (await sell(body, bearer).expect(201)).body as Venta;

  const expectNothingSaved = async () => {
    expect(await prisma.venta.count()).toBe(0);
    expect(await prisma.ventaItem.count()).toBe(0);
    expect(await prisma.ventaPago.count()).toBe(0);
    expect(await prisma.movimientoCaja.count()).toBe(0);
    expect(await prisma.movimientoStock.count()).toBe(0);
    expect(
      (await prisma.sucursal.findFirst({ where: { id: a.sucursal.id } }))?.lastSaleNumber,
    ).toBe(0);
  };

  describe('permisos', () => {
    it.each<[Method, string]>([
      ['get', '/cajas'],
      ['post', '/cajas'],
      ['patch', '/cajas/:id'],
      ['get', '/pos/estado'],
      ['post', '/pos/caja'],
      ['post', '/turnos'],
      ['get', '/turnos/actual'],
      ['post', '/turnos/cerrar'],
      ['post', '/ventas'],
      ['get', '/ventas'],
      ['get', '/ventas/:id'],
      ['post', '/ventas/:id/anular'],
      ['get', '/productos/carrito'],
    ])('%s %s exige sesión', async (method, path) => {
      await http(app)[method](path.replace(':id', a.comercio.id)).expect(401);
    });

    it('las cajas las administra el dueño; el encargado solo las ve', async () => {
      const [caja] = (await call(encargado, 'get', '/cajas').expect(200)).body as Caja[];
      const body = { sucursalId: a.sucursal.id, name: 'Caja 2' };
      await call(cajero, 'get', '/cajas').expect(403);
      for (const bearer of [cajero, encargado]) {
        await call(bearer, 'post', '/cajas', body).expect(403);
        await call(bearer, 'patch', `/cajas/${caja?.id}`, { name: 'X' }).expect(403);
      }
      await call(dueno, 'post', '/cajas', body).expect(201);
    });

    it('con PIN se abre, se vende y se cierra', async () => {
      const producto = await addProducto();
      await call(dueno, 'post', '/auth/pin', { usuarioId: a.cajero.id, pin: PIN }).expect(200);
      const { turno } = await open(dueno);
      const venta = await sold(ventaOf(producto), dueno);
      expect(venta.userName).toBe(a.cajero.name);
      await call(dueno, 'post', '/turnos/cerrar', {
        turnoId: turno?.id,
        countedCashCents: 600000,
      }).expect(200);
    });
  });

  describe('otro comercio', () => {
    it('no se ven ni se usan sus cajas, turnos, productos ni ventas', async () => {
      const ajeno = await addProducto({}, duenoB);
      const { caja, turno } = await open(duenoB);
      const venta = await sold(ventaOf(ajeno), duenoB);

      const cajas = (await call(dueno, 'get', '/cajas').expect(200)).body as Caja[];
      expect(cajas.map(({ id }) => id)).not.toContain(caja?.id);
      expect(cajas.map(({ openTurno }) => openTurno)).toEqual([null]);
      await call(dueno, 'patch', `/cajas/${caja?.id}`, { name: 'X' }).expect(404);
      await call(dueno, 'post', '/pos/caja', { cajaId: caja?.id }).expect(404);
      await call(dueno, 'post', '/cajas', { sucursalId: b.sucursal.id, name: 'X' }).expect(404);

      await open(dueno);
      await call(dueno, 'post', '/turnos/cerrar', {
        turnoId: turno?.id,
        countedCashCents: 0,
      }).expect(409);
      await call(dueno, 'get', `/ventas/${venta.id}`).expect(404);
      await call(dueno, 'post', `/ventas/${venta.id}/anular`, { reason: 'x' }).expect(404);
      expect((await call(dueno, 'get', '/ventas').expect(200)).body).toEqual([]);
      const carrito = await call(dueno, 'get', `/productos/carrito?ids=${ajeno.id}`).expect(200);
      expect(carrito.body).toEqual([]);
      await sell(ventaOf(ajeno), dueno).expect(404);

      // El mismo identificador de cobro en otro comercio no choca ni devuelve la venta ajena.
      const { requestId } = await prisma.venta.findUniqueOrThrow({ where: { id: venta.id } });
      const propia = await sold(ventaOf(await addProducto(), { requestId }), dueno);
      expect(propia.id).not.toBe(venta.id);
      expect(propia.number).toBe(1);
    });
  });

  describe('cajas y turnos', () => {
    it('la sucursal nueva arranca con una caja y se usa sola', async () => {
      expect(await status()).toMatchObject({
        caja: { name: 'Caja 1' },
        turno: null,
        ticketWidthMm: 80,
        maxDiscountPercent: 10,
      });
      await call(dueno, 'post', '/sucursales', { name: 'Centro' }).expect(201);
      const cajas = (await call(dueno, 'get', '/cajas').expect(200)).body as Caja[];
      expect(cajas.map((c) => [c.sucursal.name, c.name])).toEqual([
        ['Casa central', 'Caja 1'],
        ['Centro', 'Caja 1'],
      ]);
    });

    it('con dos cajas hay que elegir, y cada una tiene su turno', async () => {
      const body = { sucursalId: a.sucursal.id, name: 'Caja 2' };
      const caja2 = (await call(dueno, 'post', '/cajas', body).expect(201)).body as Caja;
      await call(dueno, 'post', '/cajas', body).expect(409);
      const { caja, cajas } = await status();
      expect(caja).toBeNull();
      expect(cajas).toHaveLength(2);
      await call(cajero, 'post', '/turnos', { initialCashCents: 0 }).expect(409);

      await call(cajero, 'post', '/pos/caja', { cajaId: caja2.id }).expect(200);
      expect((await open()).caja?.name).toBe('Caja 2');
      const caja1 = cajas.find(({ id }) => id !== caja2.id);
      await call(encargado, 'post', '/pos/caja', { cajaId: caja1?.id }).expect(200);
      expect((await status(encargado)).turno).toBeNull();

      // Abierta no se desactiva; la otra sí, y siempre queda una.
      await call(dueno, 'patch', `/cajas/${caja2.id}`, { isActive: false }).expect(400);
      await call(dueno, 'patch', `/cajas/${caja1?.id}`, { isActive: false }).expect(200);
      expect((await status(encargado)).caja?.id).toBe(caja2.id);
    });

    it('la lista de cajas dice quién abrió y desde cuándo, solo mientras está abierta', async () => {
      const list = async (bearer = dueno) =>
        (await call(bearer, 'get', '/cajas').expect(200)).body as Caja[];
      expect(await list()).toMatchObject([{ isOpen: false, openTurno: null }]);

      const { turno } = await open();
      const openTurno = { openedAt: turno?.openedAt, openedByName: a.cajero.name };
      expect(await list()).toMatchObject([{ isOpen: true, openTurno }]);
      expect(await list(encargado)).toMatchObject([{ isOpen: true, openTurno }]);

      await call(dueno, 'post', '/turnos/cerrar', {
        turnoId: turno?.id,
        countedCashCents: 500000,
      }).expect(200);
      expect(await list()).toMatchObject([{ isOpen: false, openTurno: null }]);
    });

    it('un encargado con sucursal asignada no ve quién abrió las cajas de otra', async () => {
      const centro = await call(dueno, 'post', '/sucursales', { name: 'Centro' }).expect(201);
      const assign = (sucursalId: string) =>
        prisma.usuario.update({ where: { id: a.encargado.id }, data: { sucursalId } });
      const casa = async () =>
        ((await call(encargado, 'get', '/cajas').expect(200)).body as Caja[]).find(
          ({ sucursal }) => sucursal.id === a.sucursal.id,
        );
      await open();

      await assign((centro.body as { id: string }).id);
      expect(await casa()).toMatchObject({ isOpen: true, openTurno: null });
      await assign(a.sucursal.id);
      expect(await casa()).toMatchObject({ openTurno: { openedByName: a.cajero.name } });
    });

    it('no deja la sucursal sin cajas ni la desactiva con una abierta', async () => {
      const { caja } = await status();
      await call(dueno, 'patch', `/cajas/${caja?.id}`, { isActive: false }).expect(400);
      const centro = await call(dueno, 'post', '/sucursales', { name: 'Centro' }).expect(201);
      const { id } = centro.body as { id: string };
      const cajaCentro = await prisma.caja.findFirstOrThrow({ where: { sucursalId: id } });
      await prisma.turnoCaja.create({
        data: {
          comercioId: a.comercio.id,
          sucursalId: id,
          cajaId: cajaCentro.id,
          openedById: a.dueno.id,
          initialCashCents: 0,
        },
      });
      await call(dueno, 'patch', `/sucursales/${id}`, { isActive: false }).expect(400);
    });

    it('dos aperturas simultáneas abren un solo turno', async () => {
      const responses = await Promise.all(
        [cajero, encargado, dueno].map((bearer) =>
          call(bearer, 'post', '/turnos', { initialCashCents: 100 }),
        ),
      );
      expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect(await prisma.turnoCaja.count()).toBe(1);
    });

    it('cierra con el efectivo esperado y el contado, una sola vez', async () => {
      const producto = await addProducto();
      const { turno } = await open();
      await sold(ventaOf(producto, { payments: [{ method: 'EFECTIVO', amountCents: 150000 }] }));
      await sold(ventaOf(producto, { payments: [{ method: 'QR', amountCents: 100000 }] }));
      const body = { turnoId: turno?.id, countedCashCents: 590000 };
      const closed = await call(cajero, 'post', '/turnos/cerrar', body).expect(200);
      expect(closed.body).toMatchObject({
        initialCashCents: 500000,
        expectedCashCents: 600000,
        countedCashCents: 590000,
        salesCount: 2,
        closedByName: a.cajero.name,
        totals: [
          { method: 'EFECTIVO', amountCents: 100000 },
          { method: 'QR', amountCents: 100000 },
        ],
      });
      await call(cajero, 'post', '/turnos/cerrar', body).expect(409);
      await sell(ventaOf(producto)).expect(409);

      // El turno siguiente arranca de cero.
      await open(cajero, 0);
      expect(await summary()).toMatchObject({ expectedCashCents: 0, salesCount: 0, totals: [] });
      await call(cajero, 'post', '/turnos/cerrar', body).expect(409);
    });
  });

  describe('vender', () => {
    it('guarda precios del momento, pagos, vuelto, caja y stock', async () => {
      const coca = await addProducto({ name: 'Coca', costCents: 60000, ivaRate: 1050 });
      const queso = await addProducto({ name: 'Queso', priceCents: 99999 });
      await open();
      const venta = await sold({
        requestId: randomUUID(),
        items: [
          {
            productoId: coca.id,
            quantity: '2',
            unitPriceCents: 100000,
            discount: { type: 'PERCENT', value: 5 },
          },
          { productoId: queso.id, quantity: '0,5', unitPriceCents: 99999 },
        ],
        discount: { type: 'AMOUNT', value: 10000 },
        payments: [
          { method: 'QR', amountCents: 100000 },
          { method: 'EFECTIVO', amountCents: 150000 },
        ],
      });
      expect(venta).toMatchObject({
        number: 1,
        subtotalCents: 240000,
        discountCents: 10000,
        totalCents: 230000,
        changeCents: 20000,
        voided: null,
        items: [
          { name: 'Coca', quantity: '2', discountCents: 10000, totalCents: 190000 },
          { name: 'Queso', quantity: '0.5', discountCents: 0, totalCents: 50000 },
        ],
      });

      // Cambiar el producto después no modifica la venta.
      await call(dueno, 'patch', `/productos/${coca.id}`, {
        name: 'Otra',
        priceCents: 1,
        costCents: 1,
      }).expect(200);
      expect((await call(cajero, 'get', `/ventas/${venta.id}`).expect(200)).body).toEqual(venta);
      const item = await prisma.ventaItem.findFirst({ where: { productoId: coca.id } });
      expect(item).toMatchObject({ costCents: 60000, ivaRate: 1050 });
      // El cajero nunca recibe el costo.
      expect(JSON.stringify(venta)).not.toContain('cost');

      const stock = await stockOf(queso.id);
      expect(stock.sucursales[0]?.quantity).toBe('-0.5');
      expect(stock.movements[0]).toMatchObject({ type: 'VENTA', reason: 'Venta 1' });
      expect(await summary()).toMatchObject({
        expectedCashCents: 630000,
        totals: [
          { method: 'EFECTIVO', amountCents: 130000 },
          { method: 'QR', amountCents: 100000 },
        ],
      });
    });

    it('con la caja cerrada no vende', async () => {
      const response = await sell(ventaOf(await addProducto())).expect(409);
      expect(message(response)).toContain('cerrada');
      await expectNothingSaved();
    });

    it('rechaza pagos, precios y productos que no corresponden, sin guardar nada', async () => {
      const producto = await addProducto();
      const inactive = await addProducto({ name: 'Viejo' });
      await call(dueno, 'patch', `/productos/${inactive.id}`, { isActive: false }).expect(200);
      await open();
      const pay = (method: 'EFECTIVO' | 'QR', amountCents: number) => ({ method, amountCents });
      const line = { productoId: producto.id, quantity: '1', unitPriceCents: 100000 };
      const cases: [Partial<CreateVentaInput>, number][] = [
        [{ payments: [pay('EFECTIVO', 99999)] }, 400],
        [{ payments: [pay('QR', 100001)] }, 400],
        [{ payments: [pay('QR', 100000), pay('EFECTIVO', 1)] }, 400],
        [{ payments: [] }, 400],
        [{ items: [] }, 400],
        [{ items: [line, line] }, 400],
        [{ items: [{ ...line, quantity: '-1' }] }, 400],
        [{ items: [{ ...line, unitPriceCents: 1 }] }, 409],
      ];
      for (const [changes, expected] of cases) {
        await sell(ventaOf(producto, changes)).expect(expected);
      }
      await sell(ventaOf(inactive)).expect(409);
      const free = { discount: { type: 'PERCENT', value: 100 } } as const;
      await sell(ventaOf(producto, free), dueno).expect(400);
      await expectNothingSaved();
    });

    it('el cajero respeta el tope que define el dueño; el encargado no tiene', async () => {
      const producto = await addProducto();
      await open();
      const withDiscount = (value: number) =>
        ventaOf(producto, { discount: { type: 'PERCENT', value } });
      await sell(withDiscount(10)).expect(201);
      expect(message(await sell(withDiscount(10.5)).expect(403))).toContain('10 %');
      await sell(withDiscount(50), encargado).expect(201);
      await call(dueno, 'patch', '/comercio', { cashierDiscountPercent: 0 }).expect(200);
      await sell(withDiscount(1)).expect(403);
      await sell(ventaOf(producto)).expect(201);
    });

    it('repetir un cobro devuelve la misma venta, también a la vez o con la caja cerrada', async () => {
      const producto = await addProducto();
      const { turno } = await open();
      const body = ventaOf(producto);
      const responses = await Promise.all([sell(body), sell(body), sell(body, encargado)]);
      expect(responses.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(new Set(responses.map((r) => (r.body as Venta).id)).size).toBe(1);
      await call(cajero, 'post', '/turnos/cerrar', {
        turnoId: turno?.id,
        countedCashCents: 0,
      }).expect(200);
      expect((await sold(body)).id).toBe((responses[0]?.body as Venta).id);
      expect(await prisma.venta.count()).toBe(1);
      expect((await stockOf(producto.id)).sucursales[0]?.quantity).toBe('-1');
    });

    it('si algo falla a mitad de la venta, no queda nada guardado', async () => {
      const producto = await addProducto();
      await open();
      const body = ventaOf(producto);
      jest.spyOn(app.get(StockService), 'change').mockRejectedValueOnce(new Error('falla'));
      await sell(body).expect(500);
      await expectNothingSaved();
      // El mismo cobro se puede reintentar y toma el número 1.
      expect((await sold(body)).number).toBe(1);
    });

    it('ventas simultáneas desde dos cajas: números seguidos y stock exacto', async () => {
      const productos = await Promise.all(
        ['A', 'B', 'C'].map((name) => addProducto({ name }).then((producto) => producto)),
      );
      const { caja } = await status();
      const body = { sucursalId: a.sucursal.id, name: 'Caja 2' };
      const caja2 = (await call(dueno, 'post', '/cajas', body).expect(201)).body as Caja;
      await call(cajero, 'post', '/pos/caja', { cajaId: caja?.id }).expect(200);
      await call(encargado, 'post', '/pos/caja', { cajaId: caja2.id }).expect(200);
      await open(cajero);
      await open(encargado);

      const responses = await Promise.all(
        Array.from({ length: 20 }, (_, index) => {
          // En distinto orden, para provocar esperas cruzadas si las hubiera.
          const lines = index % 2 ? productos : productos.toReversed();
          return sell(
            {
              requestId: randomUUID(),
              items: lines.map(({ id }) => ({
                productoId: id,
                quantity: '1',
                unitPriceCents: 100000,
              })),
              payments: [{ method: 'DEBITO', amountCents: 300000 }],
            },
            index % 2 ? cajero : encargado,
          );
        }),
      );
      expect(responses.map((r) => r.status)).toEqual(Array(20).fill(201));
      expect(responses.map((r) => (r.body as Venta).number).sort((x, y) => x - y)).toEqual(
        Array.from({ length: 20 }, (_, index) => index + 1),
      );
      for (const { id } of productos) {
        expect((await stockOf(id)).sucursales[0]?.quantity).toBe('-20');
      }
      expect((await summary(cajero)).salesCount).toBe(10);
    });

    it('cerrar mientras se vende no deja ventas fuera del cierre', async () => {
      const producto = await addProducto();
      const { turno } = await open(cajero, 0);
      const [closed, ...sales] = await Promise.all([
        call(dueno, 'post', '/turnos/cerrar', { turnoId: turno?.id, countedCashCents: 0 }),
        ...Array.from({ length: 8 }, () => sell(ventaOf(producto))),
      ]);
      expect(closed.status).toBe(200);
      const count = sales.filter((r) => r.status === 201).length;
      expect(sales.every((r) => r.status === 201 || r.status === 409)).toBe(true);
      expect(closed.body).toMatchObject({ salesCount: count, expectedCashCents: count * 100000 });
      expect(await prisma.venta.count()).toBe(count);
    });
  });

  describe('anular', () => {
    it('devuelve stock y caja, y deja quién, cuándo y por qué', async () => {
      const producto = await addProducto();
      await open();
      const venta = await sold(
        ventaOf(producto, { payments: [{ method: 'EFECTIVO', amountCents: 200000 }] }),
      );
      const path = `/ventas/${venta.id}/anular`;
      await call(cajero, 'post', path, { reason: 'Error' }).expect(403);
      await call(encargado, 'post', path, { reason: ' ' }).expect(400);

      // El encargado toma la terminal del cajero con su PIN.
      await call(cajero, 'post', '/auth/pin', { usuarioId: a.encargado.id, pin: PIN }).expect(200);
      const voided = await call(cajero, 'post', path, { reason: 'Error de carga' }).expect(200);
      expect((voided.body as Venta).voided).toMatchObject({
        userName: a.encargado.name,
        reason: 'Error de carga',
      });
      await call(dueno, 'post', path, { reason: 'Otra vez' }).expect(409);

      expect(await summary()).toMatchObject({
        expectedCashCents: 500000,
        salesCount: 0,
        voidedCount: 1,
      });
      const stock = await stockOf(producto.id);
      expect(stock.sucursales[0]?.quantity).toBe('0');
      expect(stock.movements.map(({ type }) => type)).toEqual(['ANULACION', 'VENTA']);
      const list = (await call(cajero, 'get', '/ventas').expect(200)).body as VentaSummary[];
      expect(list).toHaveLength(1);
      expect(list[0]?.voided).not.toBeNull();
    });

    it('dos anulaciones simultáneas devuelven el stock una sola vez', async () => {
      const producto = await addProducto();
      await open();
      const { id } = await sold(ventaOf(producto));
      const responses = await Promise.all(
        [dueno, encargado].map((bearer) =>
          call(bearer, 'post', `/ventas/${id}/anular`, { reason: 'x' }),
        ),
      );
      expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
      expect((await stockOf(producto.id)).sucursales[0]?.quantity).toBe('0');
    });

    it('con el turno cerrado no se anula', async () => {
      const producto = await addProducto();
      const { turno } = await open();
      const { id } = await sold(ventaOf(producto));
      await call(cajero, 'post', '/turnos/cerrar', {
        turnoId: turno?.id,
        countedCashCents: 0,
      }).expect(200);
      await call(dueno, 'post', `/ventas/${id}/anular`, { reason: 'x' }).expect(409);
    });
  });

  it('lista las ventas del turno de a páginas', async () => {
    const producto = await addProducto();
    await open();
    for (let i = 0; i < 3; i++) await sold(ventaOf(producto));
    const numbers = async (query: string) =>
      ((await call(cajero, 'get', `/ventas${query}`).expect(200)).body as VentaSummary[]).map(
        ({ number }) => number,
      );
    expect(await numbers('')).toEqual([3, 2, 1]);
    expect(await numbers('?before=3')).toEqual([2, 1]);
  });

  it('el carrito recibe precios vigentes y solo productos activos', async () => {
    const coca = await addProducto({ name: 'Coca', costCents: 1 });
    const agua = await addProducto({ name: 'Agua' });
    await call(dueno, 'patch', `/productos/${agua.id}`, { isActive: false }).expect(200);
    const response = await call(cajero, 'get', `/productos/carrito?ids=${coca.id},${agua.id}`);
    expect(response.body).toEqual([
      { id: coca.id, name: 'Coca', priceCents: 100000, codes: [], stock: '0' },
    ]);
  });
});
