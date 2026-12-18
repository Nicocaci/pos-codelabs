import type { INestApplication } from '@nestjs/common';
import type {
  CambioPrecio,
  ImportResult,
  ImportRowInput,
  PosProducto,
  PriceChangeResult,
  Producto,
  ProductoPage,
  Rubro,
  StockDetail,
} from '@codelabs-pos/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { createScenario, createTestApp, http, login, PIN } from './app';
import { resetDb } from './db';

type Method = 'get' | 'post' | 'patch' | 'put';

const PREVIEW_PRICES = '/productos/aumentos/vista-previa';
const PREVIEW_IMPORT = '/productos/importar/vista-previa';

describe('Catálogo (e2e)', () => {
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

  const addProducto = async (body: object, bearer = dueno) =>
    (
      await call(bearer, 'post', '/productos', {
        name: 'Alfajor',
        priceCents: 100000,
        ...body,
      }).expect(201)
    ).body as Producto;
  const addRubro = async (name: string, bearer = dueno) =>
    (await call(bearer, 'post', '/rubros', { name }).expect(201)).body as Rubro;
  const addProveedor = async (name: string, bearer = dueno) =>
    (await call(bearer, 'post', '/proveedores', { name }).expect(201)).body as Rubro;
  const list = async (query = '', bearer = dueno) =>
    (await call(bearer, 'get', `/productos${query}`).expect(200)).body as ProductoPage;
  const names = async (query = '') => (await list(query)).items.map(({ name }) => name);
  const history = async (id: string) =>
    (await call(dueno, 'get', `/productos/${id}/precios`).expect(200)).body as CambioPrecio[];
  const stockOf = async (id: string) =>
    (await call(dueno, 'get', `/productos/${id}/stock`).expect(200)).body as StockDetail;
  const message = (response: { body: unknown }) => (response.body as { message: string }).message;

  describe('permisos', () => {
    const routes: [Method, string][] = [
      ['get', '/rubros'],
      ['post', '/rubros'],
      ['patch', '/rubros/:id'],
      ['get', '/proveedores'],
      ['post', '/proveedores'],
      ['patch', '/proveedores/:id'],
      ['get', '/productos'],
      ['post', '/productos'],
      ['get', '/productos/:id'],
      ['patch', '/productos/:id'],
      ['get', '/productos/:id/precios'],
      ['get', '/productos/:id/stock'],
      ['post', '/productos/:id/stock'],
      ['post', PREVIEW_PRICES],
      ['post', '/productos/aumentos'],
      ['post', PREVIEW_IMPORT],
      ['post', '/productos/importar'],
    ];

    it.each(routes)('%s %s: rechaza sin sesión y al cajero', async (method, route) => {
      const path = route.replace(':id', a.comercio.id);
      await http(app)[method](path).expect(401);
      await call(cajero, method, path, {}).expect(403);
    });

    it('las búsquedas del POS exigen sesión y aceptan cajeros, también con PIN', async () => {
      await addProducto({ codes: ['779001'], costCents: 40000 });
      await http(app).get('/productos/buscar?q=alfajor').expect(401);
      await http(app).get('/productos/codigo/779001').expect(401);

      const check = async (bearer: string) => {
        const found = await call(bearer, 'get', '/productos/buscar?q=alfajor').expect(200);
        const byCode = await call(bearer, 'get', '/productos/codigo/779001').expect(200);
        expect(found.body).toEqual([byCode.body]);
        // El cajero no recibe el costo.
        expect(Object.keys(byCode.body as PosProducto).sort()).toEqual(
          ['codes', 'id', 'name', 'priceCents', 'stock'].sort(),
        );
      };
      await check(cajero);
      await call(dueno, 'post', '/auth/pin', { usuarioId: a.cajero.id, pin: PIN }).expect(200);
      await check(dueno);
    });

    it('el encargado administra el catálogo', async () => {
      const producto = await addProducto({}, encargado);
      await call(encargado, 'patch', `/productos/${producto.id}`, { priceCents: 5 }).expect(200);
    });
  });

  describe('otro comercio', () => {
    it('no se ve ni se modifica', async () => {
      const rubro = await addRubro('Bebidas', duenoB);
      const proveedor = await addProveedor('Distribuidora', duenoB);
      const producto = await addProducto({ codes: ['779001'], rubroId: rubro.id }, duenoB);

      expect((await list()).total).toBe(0);
      expect((await call(dueno, 'get', '/rubros').expect(200)).body).toEqual([]);
      expect((await call(dueno, 'get', '/proveedores').expect(200)).body).toEqual([]);
      expect((await call(dueno, 'get', '/productos/buscar?q=alfajor').expect(200)).body).toEqual(
        [],
      );
      await call(dueno, 'get', '/productos/codigo/779001').expect(404);
      await call(dueno, 'patch', `/rubros/${rubro.id}`, { name: 'X' }).expect(404);
      await call(dueno, 'patch', `/proveedores/${proveedor.id}`, { name: 'X' }).expect(404);
      const path = `/productos/${producto.id}`;
      await call(dueno, 'get', path).expect(404);
      await call(dueno, 'patch', path, { priceCents: 1 }).expect(404);
      await call(dueno, 'get', `${path}/precios`).expect(404);
      await call(dueno, 'get', `${path}/stock`).expect(404);
      const adjust = { mode: 'SUMAR', quantity: '1', reason: 'x' };
      await call(dueno, 'post', `${path}/stock`, {
        ...adjust,
        sucursalId: a.sucursal.id,
      }).expect(404);

      // Tampoco se pueden usar sus rubros, proveedores ni sucursales.
      const own = await addProducto({ codes: ['779001'] });
      const body = { name: 'X', priceCents: 1 };
      await call(dueno, 'post', '/productos', { ...body, rubroId: rubro.id }).expect(400);
      await call(dueno, 'post', '/productos', { ...body, proveedorId: proveedor.id }).expect(400);
      await call(dueno, 'post', `/productos/${own.id}/stock`, {
        ...adjust,
        sucursalId: b.sucursal.id,
      }).expect(404);
    });

    it('los aumentos y la importación no lo tocan', async () => {
      const other = await addProducto({ codes: ['779001'] }, duenoB);
      const own = await addProducto({ codes: ['779001'] });

      const preview = await call(dueno, 'post', PREVIEW_PRICES, { percent: 10 }).expect(200);
      const { catalogVersion, items } = preview.body as PriceChangeResult;
      expect(items.map(({ id }) => id)).toEqual([own.id]);
      await call(dueno, 'post', '/productos/aumentos', { percent: 10, catalogVersion }).expect(200);

      const rows = [{ row: 2, codigo: '779001', precio: 5000, stock: 7, rubro: 'Nuevo' }];
      await call(dueno, 'post', '/productos/importar', {
        rows,
        catalogVersion: catalogVersion + 1,
      }).expect(200);

      const after = await call(duenoB, 'get', `/productos/${other.id}`).expect(200);
      expect(after.body).toEqual(other);
      const changed = await call(dueno, 'get', `/productos/${own.id}`).expect(200);
      expect(changed.body).toMatchObject({ priceCents: 500000, stock: '7' });
    });
  });

  describe('rubros y proveedores', () => {
    it.each(['rubros', 'proveedores'])('%s: crea, edita y evita repetidos', async (path) => {
      const created = await call(dueno, 'post', `/${path}`, { name: 'Almacén' }).expect(201);
      const { id } = created.body as Rubro;
      await call(dueno, 'post', `/${path}`, { name: ' ALMACEN ' }).expect(409);
      await call(dueno, 'post', `/${path}`, { name: 'Otro' }).expect(201);
      await call(dueno, 'patch', `/${path}/${id}`, { name: 'otro' }).expect(409);
      const updated = await call(dueno, 'patch', `/${path}/${id}`, { isActive: false }).expect(200);
      expect(updated.body).toMatchObject({ id, name: 'Almacén', isActive: false });
    });

    it('no se asigna un rubro inactivo, pero el producto que ya lo tenía se edita', async () => {
      const rubro = await addRubro('Bebidas');
      const producto = await addProducto({ rubroId: rubro.id });
      await call(dueno, 'patch', `/rubros/${rubro.id}`, { isActive: false }).expect(200);
      const body = { name: 'X', priceCents: 1, rubroId: rubro.id };
      await call(dueno, 'post', '/productos', body).expect(400);
      await call(dueno, 'patch', `/productos/${producto.id}`, body).expect(200);
    });
  });

  describe('productos', () => {
    it('usa IVA 21 % y costo vacío por defecto', async () => {
      const producto = await addProducto({});
      expect(producto).toMatchObject({ ivaRate: 2100, costCents: null, codes: [], stock: '0' });
    });

    it('valida precio, IVA y códigos', async () => {
      const base = { name: 'X', priceCents: 100 };
      for (const wrong of [
        { priceCents: 0 },
        { priceCents: 10.5 },
        { ivaRate: 2000 },
        { costCents: -1 },
        { codes: ['con espacio'] },
        { name: ' ' },
      ]) {
        await call(dueno, 'post', '/productos', { ...base, ...wrong }).expect(400);
      }
      expect((await list()).total).toBe(0);
    });

    it('no repite códigos y avisa de quién es', async () => {
      await addProducto({ name: 'Coca', codes: ['1', '2'] });
      const body = { name: 'Pepsi', priceCents: 100, codes: ['2'] };
      const response = await call(dueno, 'post', '/productos', body).expect(409);
      expect(message(response)).toContain('"Coca"');
      const pepsi = await addProducto({ name: 'Pepsi', codes: ['3'] });
      await call(dueno, 'patch', `/productos/${pepsi.id}`, { codes: ['1'] }).expect(409);

      // Reemplazar los códigos libera los que se quitan.
      const updated = await call(dueno, 'patch', `/productos/${pepsi.id}`, {
        codes: ['4', '5'],
      }).expect(200);
      expect((updated.body as Producto).codes).toEqual(['4', '5']);
      await addProducto({ name: 'Otra', codes: ['3'] });
    });

    it('busca por palabras sin acentos, por código, rubro y estado', async () => {
      const rubro = await addRubro('Almacén');
      const azucar = await addProducto({ name: 'Azúcar Ledesma 1kg', rubroId: rubro.id });
      await addProducto({ name: 'Yerba 100%', codes: ['7791234'] });

      expect(await names('?q=ledesma%20azucar')).toEqual(['Azúcar Ledesma 1kg']);
      expect(await names('?q=779')).toEqual(['Yerba 100%']);
      expect(await names('?q=%25')).toEqual(['Yerba 100%']);
      expect(await names(`?rubroId=${rubro.id}`)).toEqual(['Azúcar Ledesma 1kg']);

      await call(dueno, 'patch', `/productos/${azucar.id}`, { isActive: false }).expect(200);
      expect(await names()).toEqual(['Yerba 100%']);
      expect(await names('?estado=inactivos')).toEqual(['Azúcar Ledesma 1kg']);
      expect((await call(cajero, 'get', '/productos/buscar?q=azucar').expect(200)).body).toEqual(
        [],
      );
    });

    it('el POS sin texto lista los productos activos por nombre', async () => {
      await addProducto({ name: 'Yerba' });
      await addProducto({ name: 'Agua' });
      const { id } = await addProducto({ name: 'Coca' });
      await addProducto({ name: 'Ajeno' }, duenoB);
      await call(dueno, 'patch', `/productos/${id}`, { isActive: false }).expect(200);
      const response = await call(cajero, 'get', '/productos/buscar').expect(200);
      expect((response.body as PosProducto[]).map(({ name }) => name)).toEqual(['Agua', 'Yerba']);
    });

    it('un producto inactivo no se encuentra por código', async () => {
      const { id } = await addProducto({ codes: ['1'] });
      await call(dueno, 'patch', `/productos/${id}`, { isActive: false }).expect(200);
      await call(cajero, 'get', '/productos/codigo/1').expect(404);
    });

    it('guarda en el historial solo los cambios de precio', async () => {
      const { id } = await addProducto({});
      await call(dueno, 'patch', `/productos/${id}`, { priceCents: 120000 }).expect(200);
      await call(dueno, 'patch', `/productos/${id}`, { priceCents: 120000, name: 'X' }).expect(200);
      expect(await history(id)).toEqual([
        expect.objectContaining({
          oldPriceCents: 100000,
          newPriceCents: 120000,
          origin: 'MANUAL',
          userName: a.dueno.name,
        }),
      ]);
    });
  });

  describe('stock', () => {
    const adjust = (id: string, body: object, bearer = dueno) =>
      call(bearer, 'post', `/productos/${id}/stock`, {
        sucursalId: a.sucursal.id,
        mode: 'SUMAR',
        reason: 'Compra',
        ...body,
      });

    it('suma, descuenta y cuenta, dejando movimientos', async () => {
      const { id } = await addProducto({});
      await adjust(id, { quantity: '10' }).expect(204);
      await adjust(id, { quantity: '-12,5', reason: 'Rotura' }).expect(204);
      await adjust(id, { mode: 'CONTAR', quantity: '8', reason: 'Recuento' }).expect(204);
      await adjust(id, { mode: 'CONTAR', quantity: '8', reason: 'Igual' }).expect(204);

      const detail = await stockOf(id);
      expect(detail.sucursales).toEqual([expect.objectContaining({ quantity: '8' })]);
      expect(detail.movements.map((m) => [m.reason, m.delta, m.balance])).toEqual([
        ['Recuento', '10.5', '8'],
        ['Rotura', '-12.5', '-2.5'],
        ['Compra', '10', '10'],
      ]);
    });

    it('exige motivo y una cantidad válida', async () => {
      const { id } = await addProducto({});
      await adjust(id, { quantity: '1', reason: ' ' }).expect(400);
      await adjust(id, { quantity: '1,2345' }).expect(400);
      await adjust(id, { quantity: 'mucho' }).expect(400);
    });

    it('un encargado con sucursal fija ajusta solo la suya', async () => {
      const { id } = await addProducto({});
      const centro = await prisma.sucursal.create({
        data: { comercioId: a.comercio.id, name: 'Centro' },
      });
      await prisma.usuario.update({
        where: { id: a.encargado.id },
        data: { sucursalId: a.sucursal.id },
      });
      const { bearer } = await login(app, a.encargado.email);
      await adjust(id, { quantity: '1', sucursalId: centro.id }, bearer).expect(403);
      await adjust(id, { quantity: '1' }, bearer).expect(204);
    });

    it('los ajustes simultáneos no se pisan', async () => {
      const { id } = await addProducto({});
      const responses = await Promise.all(
        Array.from({ length: 10 }, () => adjust(id, { quantity: '1' })),
      );
      expect(responses.map(({ status }) => status)).toEqual(Array(10).fill(204));
      const detail = await stockOf(id);
      expect(detail.sucursales[0]?.quantity).toBe('10');
      expect(detail.movements.map((m) => Number(m.balance)).sort((x, y) => x - y)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
      ]);
    });
  });

  describe('aumentos masivos', () => {
    const preview = async (body: object) =>
      (await call(dueno, 'post', PREVIEW_PRICES, body).expect(200)).body as PriceChangeResult;
    const apply = (body: object) => call(dueno, 'post', '/productos/aumentos', body);

    it('la vista previa no guarda y aplicar cambia solo lo filtrado', async () => {
      const rubro = await addRubro('Bebidas');
      const proveedor = await addProveedor('Distribuidora');
      const both = { rubroId: rubro.id, proveedorId: proveedor.id };
      const coca = await addProducto({ name: 'Coca', priceCents: 123400, costCents: 500, ...both });
      const agua = await addProducto({ name: 'Agua', rubroId: rubro.id });
      const inactive = await addProducto({ name: 'Vieja', ...both });
      await call(dueno, 'patch', `/productos/${inactive.id}`, { isActive: false }).expect(200);

      const request = { percent: 10, roundToCents: 5000, ...both };
      const { catalogVersion, total, items } = await preview(request);
      expect({ total, items }).toEqual({
        total: 1,
        items: [{ id: coca.id, name: 'Coca', oldPriceCents: 123400, newPriceCents: 135000 }],
      });
      expect((await list('?q=coca')).items[0]).toEqual(coca);

      await apply({ ...request, catalogVersion }).expect(200);
      expect((await list('?q=coca')).items[0]).toEqual({ ...coca, priceCents: 135000 });
      expect((await list('?q=agua')).items[0]).toEqual(agua);
      expect(await history(coca.id)).toEqual([
        expect.objectContaining({ origin: 'AUMENTO', newPriceCents: 135000 }),
      ]);
    });

    it('si el catálogo cambió después de la vista previa, no aplica nada', async () => {
      const { id } = await addProducto({});
      const { catalogVersion } = await preview({ percent: 10 });
      await call(dueno, 'patch', `/productos/${id}`, { priceCents: 200000 }).expect(200);
      await apply({ percent: 10, catalogVersion }).expect(409);
      expect((await list()).items[0]?.priceCents).toBe(200000);
    });

    it('dos pedidos simultáneos aplican el aumento una sola vez', async () => {
      const { id } = await addProducto({});
      const { catalogVersion } = await preview({ percent: 10 });
      const responses = await Promise.all([
        apply({ percent: 10, catalogVersion }),
        apply({ percent: 10, catalogVersion }),
      ]);
      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect((await list()).items[0]?.priceCents).toBe(110000);
      expect(await history(id)).toHaveLength(1);
    });

    it('valida el porcentaje y rechaza precios fuera de rango sin cambiar nada', async () => {
      await addProducto({ name: 'Barato' });
      await addProducto({ name: 'Caro', priceCents: 1_900_000_000 });
      for (const percent of [0, -95, 501, 1.234]) {
        await call(dueno, 'post', PREVIEW_PRICES, { percent }).expect(400);
      }
      const { body } = await call(dueno, 'post', PREVIEW_PRICES, { percent: 10 }).expect(400);
      expect(message({ body })).toContain('"Caro"');
      expect(await prisma.cambioPrecio.count()).toBe(0);
    });
  });

  describe('importación', () => {
    const preview = async (rows: ImportRowInput[]) =>
      (await call(dueno, 'post', PREVIEW_IMPORT, { rows }).expect(200)).body as ImportResult;
    const apply = (rows: ImportRowInput[], catalogVersion: number) =>
      call(dueno, 'post', '/productos/importar', { rows, catalogVersion });

    it('crea, actualiza sin pisar las celdas vacías y deja igual lo que no cambia', async () => {
      const rubro = await addRubro('Bebidas');
      const coca = await addProducto({
        name: 'Coca',
        codes: ['111'],
        costCents: 500,
        rubroId: rubro.id,
      });
      await addProducto({ name: 'Igual', codes: ['222'] });
      const rows: ImportRowInput[] = [
        { row: 2, codigo: 111, precio: '1.500,50', stock: 4 },
        { row: 3, codigo: '222', nombre: 'Igual', precio: 1000 },
        {
          row: 4,
          codigo: '00333',
          nombre: 'Galletitas',
          rubro: 'Almacén',
          proveedor: 'Distri',
          costo: 800.456,
          precio: 1200,
          iva: 0.105,
          stock: '2,5',
        },
        { row: 5, nombre: 'Sin código', rubro: ' bebidas', precio: 10 },
      ];

      const result = await preview(rows);
      expect(result).toMatchObject({
        created: 2,
        updated: 1,
        unchanged: 1,
        newRubros: ['Almacén'],
        newProveedores: ['Distri'],
        errors: [],
      });
      expect((await list()).total).toBe(2);

      await apply(rows, result.catalogVersion).expect(200);
      const items = new Map((await list()).items.map((item) => [item.name, item]));
      expect(items.get('Coca')).toEqual({ ...coca, priceCents: 150050, stock: '4' });
      expect(items.get('Galletitas')).toMatchObject({
        codes: ['00333'],
        rubro: { name: 'Almacén' },
        proveedor: { name: 'Distri' },
        costCents: 80046,
        priceCents: 120000,
        ivaRate: 1050,
        stock: '2.5',
      });
      expect(items.get('Sin código')).toMatchObject({ rubro: { id: rubro.id }, ivaRate: 2100 });
      expect(await history(coca.id)).toEqual([expect.objectContaining({ origin: 'IMPORTACION' })]);
      expect((await stockOf(coca.id)).movements).toEqual([
        expect.objectContaining({ type: 'IMPORTACION', delta: '4', balance: '4' }),
      ]);

      // Repetir el mismo pedido no duplica los productos sin código.
      await apply(rows, result.catalogVersion).expect(409);
      expect((await list()).total).toBe(4);
    });

    it('marca los errores por fila y no guarda nada', async () => {
      await addProducto({ name: 'Coca', codes: ['1', '2'] });
      const rows: ImportRowInput[] = [
        { row: 2, nombre: 'Buena', precio: 100 },
        { row: 3, codigo: '7,79E+12', nombre: 'X', precio: 100 },
        { row: 4, codigo: 7791234567890123, nombre: 'X', precio: 100 },
        { row: 5, codigo: '9', precio: 100 },
        { row: 6, codigo: '9', nombre: 'X', precio: 100 },
        { row: 7, nombre: 'X' },
        { row: 8, nombre: 'X', precio: 'caro' },
        { row: 9, nombre: 'X', precio: 100, iva: 20 },
        { row: 10, nombre: 'X', precio: 100, stock: '1,23456' },
        { row: 11, codigo: '1', precio: 100 },
        { row: 12, codigo: '2', precio: 200 },
      ];
      const { errors, catalogVersion } = await preview(rows);
      expect(errors.map(({ row }) => row)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 12]);
      await apply(rows, catalogVersion).expect(400);
      expect(await names()).toEqual(['Coca']);
    });

    it('reactiva el producto y el rubro que vuelven a aparecer', async () => {
      const rubro = await addRubro('Bebidas');
      const { id } = await addProducto({ codes: ['1'] });
      await call(dueno, 'patch', `/rubros/${rubro.id}`, { isActive: false }).expect(200);
      await call(dueno, 'patch', `/productos/${id}`, { isActive: false }).expect(200);
      const rows: ImportRowInput[] = [{ row: 2, codigo: '1', rubro: 'Bebidas' }];
      const { catalogVersion, updated } = await preview(rows);
      expect(updated).toBe(1);
      await apply(rows, catalogVersion).expect(200);
      expect((await list()).items).toEqual([
        expect.objectContaining({ id, rubro: { id: rubro.id, name: 'Bebidas' } }),
      ]);
      const rubros = (await call(dueno, 'get', '/rubros').expect(200)).body as Rubro[];
      expect(rubros[0]?.isActive).toBe(true);
    });

    it('acepta 5.000 filas, las actualiza después y rechaza 5.001', async () => {
      const build = (count: number, precio: number): ImportRowInput[] =>
        Array.from({ length: count }, (_, index) => ({
          row: index + 2,
          codigo: `779${String(index).padStart(10, '0')}`,
          nombre: `Producto número ${index} con un nombre de largo habitual`,
          rubro: `Rubro ${index % 20}`,
          proveedor: `Proveedor ${index % 30}`,
          costo: precio / 2,
          precio,
          iva: 21,
          stock: index % 50,
        }));
      const first = build(5000, 1000);
      const created = await preview(first);
      expect(created).toMatchObject({ created: 5000, errors: [] });
      await apply(first, created.catalogVersion).expect(200);

      const second = build(5000, 1100);
      const updated = await preview(second);
      expect(updated).toMatchObject({ created: 0, updated: 5000 });
      await apply(second, updated.catalogVersion).expect(200);

      expect(await prisma.producto.count({ where: { priceCents: 110000 } })).toBe(5000);
      expect(await prisma.cambioPrecio.count()).toBe(5000);
      // Solo hay movimiento donde el stock cambió: 4.900 en la primera y ninguno en la segunda.
      expect(await prisma.movimientoStock.count()).toBe(4900);
      await call(dueno, 'post', PREVIEW_IMPORT, { rows: build(5001, 1) }).expect(400);
    }, 60_000);
  });
});
