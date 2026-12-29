import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type {
  CreateVentaInput,
  Producto,
  ReporteProductos,
  ReporteVentas,
  StockNegativo,
  Venta,
} from '@codelabs-pos/shared';
import type { Prisma } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { createScenario, createTestApp, http, login, PIN } from './app';
import { resetDb } from './db';

type Scenario = Awaited<ReturnType<typeof createScenario>>;

const DAY = 'from=2026-12-18&to=2026-12-18';
const NOON = '2026-12-18T15:00:00Z';

describe('Reportes (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let a: Scenario;
  let b: Scenario;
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
    await call(cajero, 'post', '/turnos', { initialCashCents: 0 }).expect(201);
    await call(duenoB, 'post', '/turnos', { initialCashCents: 0 }).expect(201);
  });
  afterAll(() => app.close());

  const call = (bearer: string, method: 'get' | 'post' | 'patch', path: string, body?: object) =>
    http(app)[method](path).set('Authorization', bearer).send(body);
  const get = async <T>(path: string, bearer = dueno) =>
    (await call(bearer, 'get', path).expect(200)).body as T;
  const ventas = (query = DAY, bearer = dueno) =>
    get<ReporteVentas>(`/reportes/ventas?${query}`, bearer);
  const productos = (query = DAY, bearer = dueno) =>
    get<ReporteProductos>(`/reportes/productos?${query}`, bearer);
  const negativos = (query = '', bearer = dueno) =>
    get<StockNegativo>(`/reportes/stock-negativo${query}`, bearer);

  const createProducto = async (name: string, changes: object = {}, bearer = dueno) =>
    (await call(bearer, 'post', '/productos', { name, priceCents: 100000, ...changes }).expect(201))
      .body as Producto;

  /** Vende por la api y mueve la venta al instante pedido. */
  const sell = async (
    producto: Producto,
    changes: Partial<CreateVentaInput> = {},
    { at = NOON, bearer = cajero } = {},
  ) => {
    const response = await call(bearer, 'post', '/ventas', {
      requestId: randomUUID(),
      items: [{ productoId: producto.id, quantity: '1', unitPriceCents: producto.priceCents }],
      payments: [{ method: 'EFECTIVO', amountCents: producto.priceCents }],
      ...changes,
    }).expect(201);
    const { id } = response.body as Venta;
    return prisma.venta.update({ where: { id }, data: { createdAt: new Date(at) } });
  };
  const voidSale = (id: string) =>
    call(dueno, 'post', `/ventas/${id}/anular`, { reason: 'Error' }).expect(200);

  const createSucursal = async () => {
    const response = await call(dueno, 'post', '/sucursales', { name: 'Centro' }).expect(201);
    return (response.body as { id: string }).id;
  };
  const assignEncargado = () =>
    prisma.usuario.update({
      where: { id: a.encargado.id },
      data: { sucursalId: a.sucursal.id },
    });

  describe('acceso', () => {
    const paths = [
      `/reportes/ventas?${DAY}`,
      `/reportes/productos?${DAY}`,
      '/reportes/stock-negativo',
    ];

    it.each(paths)('%s es para dueño y encargado con contraseña', async (path) => {
      await http(app).get(path).expect(401);
      await call(cajero, 'get', path).expect(403);
      await call(encargado, 'get', path).expect(200);
      await call(cajero, 'post', '/auth/pin', { usuarioId: a.encargado.id, pin: PIN }).expect(200);
      await call(cajero, 'get', path).expect(403);
    });

    it('no se ve nada de otro comercio, ni pidiendo su sucursal', async () => {
      const ajeno = await createProducto('Ajeno', {}, duenoB);
      await sell(ajeno, {}, { bearer: duenoB });
      for (const query of [DAY, `${DAY}&sucursalId=${b.sucursal.id}`]) {
        expect(await ventas(query)).toMatchObject({
          resumen: { salesCount: 0, totalCents: 0, averageCents: null, voidedCount: 0 },
          medios: [],
          cajeros: [],
        });
        expect(await productos(query)).toMatchObject({
          items: [],
          total: 0,
          totals: { totalCents: 0 },
        });
      }
      expect(await negativos()).toMatchObject({ items: [], total: 0 });
      expect(await negativos(`?sucursalId=${b.sucursal.id}`)).toMatchObject({ items: [] });
      expect((await ventas(DAY, duenoB)).resumen.salesCount).toBe(1);
      expect((await productos(DAY, duenoB)).total).toBe(1);
      expect((await negativos('', duenoB)).total).toBe(1);
    });

    it('un encargado con sucursal asignada solo ve la suya', async () => {
      const producto = await createProducto('Alfajor');
      const centro = await createSucursal();
      await sell(producto);
      const otra = await sell(producto);
      await prisma.venta.update({ where: { id: otra.id }, data: { sucursalId: centro } });
      await prisma.stock.create({
        data: {
          comercioId: a.comercio.id,
          sucursalId: centro,
          productoId: producto.id,
          quantity: -5,
        },
      });
      expect((await ventas()).resumen.salesCount).toBe(2);
      expect((await ventas(`${DAY}&sucursalId=${centro}`)).resumen.salesCount).toBe(1);
      expect((await negativos()).items.map((i) => i.quantity)).toEqual(['-5', '-2']);

      await assignEncargado();
      expect((await ventas(DAY, encargado)).resumen.salesCount).toBe(1);
      expect((await productos(DAY, encargado)).items).toMatchObject([{ quantity: '1' }]);
      expect((await negativos('', encargado)).items).toMatchObject([{ quantity: '-2' }]);
      const query = `sucursalId=${centro}`;
      expect((await ventas(`${DAY}&${query}`, encargado)).resumen.salesCount).toBe(0);
      expect((await productos(`${DAY}&${query}`, encargado)).items).toEqual([]);
      expect((await negativos(`?${query}`, encargado)).items).toEqual([]);
    });

    it.each([
      '',
      'from=2026-12-18',
      'from=18/12/2026&to=2026-12-18',
      'from=2026-12-19&to=2026-12-18',
      'from=2025-12-01&to=2026-12-18',
      'from=9999-12-31&to=9999-12-31',
      `${DAY}&sucursalId=x`,
    ])('rechaza el período "%s"', async (query) => {
      await call(dueno, 'get', `/reportes/ventas?${query}`).expect(400);
      await call(dueno, 'get', `/reportes/productos?${query}`).expect(400);
    });
  });

  it('los totales por día, medio y cajero coinciden con el resumen, sin las anuladas', async () => {
    const alfajor = await createProducto('Alfajor');
    await sell(alfajor);
    await sell(alfajor, {}, { at: '2026-12-20T15:00:00Z' });
    // $ 3.000 con 10 % en el producto y $ 10 sobre el total: quedan $ 2.690.
    const discounted: Partial<CreateVentaInput> = {
      items: [
        {
          productoId: alfajor.id,
          quantity: '3',
          unitPriceCents: 100000,
          discount: { type: 'PERCENT', value: 10 },
        },
      ],
      discount: { type: 'AMOUNT', value: 1000 },
      payments: [
        { method: 'QR', amountCents: 169000 },
        { method: 'EFECTIVO', amountCents: 200000 },
      ],
    };
    await sell(alfajor, discounted, { bearer: dueno });
    await voidSale((await sell(alfajor)).id);

    const reporte = await ventas('from=2026-12-17&to=2026-12-20');
    expect(reporte.resumen).toEqual({
      salesCount: 3,
      totalCents: 469000,
      averageCents: 156333,
      discountCents: 31000,
      voidedCount: 1,
      voidedCents: 100000,
    });
    expect(reporte.dias).toEqual([
      { day: '2026-12-17', salesCount: 0, totalCents: 0 },
      { day: '2026-12-18', salesCount: 2, totalCents: 369000 },
      { day: '2026-12-19', salesCount: 0, totalCents: 0 },
      { day: '2026-12-20', salesCount: 1, totalCents: 100000 },
    ]);
    // El vuelto no cuenta como vendido.
    expect(reporte.medios).toEqual([
      { method: 'EFECTIVO', qr: null, totalCents: 300000 },
      { method: 'QR', qr: 'MANUAL', totalCents: 169000 },
    ]);
    expect(reporte.cajeros).toEqual([
      {
        usuarioId: a.dueno.id,
        name: a.dueno.name,
        salesCount: 1,
        totalCents: 269000,
        averageCents: 269000,
        voidedCount: 0,
      },
      {
        usuarioId: a.cajero.id,
        name: a.cajero.name,
        salesCount: 2,
        totalCents: 200000,
        averageCents: 100000,
        voidedCount: 1,
      },
    ]);
    const { items, totals } = await productos('from=2026-12-17&to=2026-12-20');
    expect(items).toMatchObject([{ name: 'Alfajor', quantity: '5', totalCents: 470000 }]);
    expect(totals).toEqual({ productsCents: 470000, saleDiscountCents: 1000, totalCents: 469000 });
  });

  it('separa el QR confirmado por Mercado Pago del registrado a mano', async () => {
    const producto = await createProducto('Alfajor');
    const qr = { payments: [{ method: 'QR' as const, amountCents: 100000 }] };
    await sell(producto, qr);
    for (const _ of [1, 2]) {
      const venta = await sell(producto, qr);
      await prisma.cobroQr.create({
        data: {
          comercioId: a.comercio.id,
          sucursalId: a.sucursal.id,
          turnoId: venta.turnoId,
          usuarioId: a.cajero.id,
          requestId: venta.requestId,
          status: 'PAGADO',
          amountCents: 100000,
          sale: {},
          expiresAt: new Date(NOON),
          ventaId: venta.id,
        },
      });
    }
    expect((await ventas()).medios).toEqual([
      { method: 'QR', qr: 'CONFIRMADO', totalCents: 200000 },
      { method: 'QR', qr: 'MANUAL', totalCents: 100000 },
    ]);
  });

  it('una venta de las 23:59 y otra de las 00:01 de Argentina caen en días distintos', async () => {
    const producto = await createProducto('Alfajor');
    // En UTC las dos son del 18.
    await sell(producto, {}, { at: '2026-12-18T02:59:00Z' });
    await sell(producto, {}, { at: '2026-12-18T03:01:00Z' });
    const count = async (from: string, to: string) =>
      (await ventas(`from=${from}&to=${to}`)).dias.map(({ salesCount }) => salesCount);
    expect(await count('2026-12-17', '2026-12-18')).toEqual([1, 1]);
    expect(await count('2026-12-17', '2026-12-17')).toEqual([1]);
    expect(await count('2026-12-18', '2026-12-18')).toEqual([1]);
    expect((await productos()).items).toMatchObject([{ quantity: '1' }]);
  });

  it('cuenta las ventas facturadas, pendientes, rechazadas y sin factura', async () => {
    const producto = await createProducto('Alfajor');
    const invoice = async (
      status: Prisma.ComprobanteCreateManyInput['status'],
      changes: Partial<Prisma.ComprobanteCreateManyInput> = {},
      at = NOON,
    ) => {
      const venta = await sell(producto, {}, { at });
      await prisma.comprobante.create({
        data: {
          comercioId: a.comercio.id,
          sucursalId: a.sucursal.id,
          ventaId: venta.id,
          kind: 'FACTURA',
          status,
          environment: 'PRODUCCION',
          totalCents: venta.totalCents,
          ...changes,
        },
      });
      return venta;
    };
    await invoice('AUTORIZADO');
    await invoice('AUTORIZADO');
    await invoice('AUTORIZADO', { environment: 'HOMOLOGACION' });
    await invoice('PENDIENTE');
    await invoice('RECHAZADO');
    await sell(producto);
    // De otro día, y una anulada con su nota de crédito: no cuentan.
    await invoice('RECHAZADO', {}, '2026-12-19T15:00:00Z');
    const { id } = await invoice('AUTORIZADO');
    await prisma.venta.update({ where: { id }, data: { status: 'ANULADA' } });

    const { facturas, resumen } = await ventas();
    expect(facturas).toEqual({
      authorizedCount: 3,
      testCount: 1,
      pendingCount: 1,
      rejectedCount: 1,
      noneCount: 1,
    });
    expect(resumen).toMatchObject({ salesCount: 6, voidedCount: 1 });
  });

  describe('productos', () => {
    it('ordena por importe, busca por nombre o código y un renombrado sigue siendo uno', async () => {
      const cafe = await createProducto('Café 100% molido', { codes: ['7791'] });
      const agua = await createProducto('Agua', { priceCents: 30000 });
      await sell(agua);
      await sell(cafe);
      await call(dueno, 'patch', `/productos/${agua.id}`, { name: 'Agua mineral' }).expect(200);
      await sell(agua);

      const names = async (q: string) =>
        (await productos(`${DAY}&q=${encodeURIComponent(q)}`)).items.map(({ name }) => name);
      expect(await names('')).toEqual(['Café 100% molido', 'Agua mineral']);
      expect(await names('MOLIDO cafe')).toEqual(['Café 100% molido']);
      expect(await names('779')).toEqual(['Café 100% molido']);
      expect(await names('%')).toEqual(['Café 100% molido']);
      expect(await names("'; --")).toEqual([]);
      // Los totales son del período, no de la búsqueda.
      expect(await productos(`${DAY}&q=agua`)).toMatchObject({
        items: [{ quantity: '2', totalCents: 60000 }],
        total: 1,
        totals: { totalCents: 160000 },
      });
    });

    it('pagina', async () => {
      const producto = await createProducto('Producto');
      const { id } = await sell(producto);
      const comercioId = a.comercio.id;
      const extra = Array.from({ length: 50 }, (_, i) => ({ id: randomUUID(), i }));
      await prisma.producto.createMany({
        data: extra.map(({ id: productoId, i }) => ({
          id: productoId,
          comercioId,
          name: `P${i}`,
          searchName: `p${i}`,
          priceCents: 1,
        })),
      });
      await prisma.ventaItem.createMany({
        data: extra.map(({ id: productoId, i }) => ({
          comercioId,
          ventaId: id,
          productoId,
          position: i + 10,
          name: `P${i}`,
          quantity: 1,
          unitPriceCents: 1,
          ivaRate: 2100,
          discountCents: 0,
          totalCents: 1,
        })),
      });
      const first = await productos();
      const second = await productos(`${DAY}&page=2`);
      expect([first.items.length, second.items.length, first.total]).toEqual([50, 1, 51]);
      const ids = [...first.items, ...second.items].map(({ productoId }) => productoId);
      expect(new Set(ids).size).toBe(51);
      await call(dueno, 'get', `/reportes/productos?${DAY}&page=0`).expect(400);
    });
  });

  it('el stock negativo muestra lo de ahora, también de productos desactivados', async () => {
    const poco = await createProducto('Poco');
    const mucho = await createProducto('Mucho');
    await createProducto('En cero');
    await sell(poco);
    await sell(mucho);
    await sell(mucho);
    await call(dueno, 'patch', `/productos/${poco.id}`, { isActive: false }).expect(200);
    expect(await negativos()).toEqual({
      items: [
        {
          productoId: mucho.id,
          name: 'Mucho',
          isActive: true,
          sucursalId: a.sucursal.id,
          sucursalName: a.sucursal.name,
          quantity: '-2',
        },
        expect.objectContaining({ name: 'Poco', isActive: false, quantity: '-1' }),
      ],
      total: 2,
      pageSize: 50,
    });
    expect(await negativos('?page=2')).toMatchObject({ items: [], total: 2 });
  });
});
