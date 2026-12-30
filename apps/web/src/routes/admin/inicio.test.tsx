import { fireEvent, screen, within } from '@testing-library/react';
import {
  addDays,
  dayOf,
  daysBetween,
  type Caja,
  type Cierre,
  type PagoParaResolver,
  type ReporteProductos,
  type ReporteVentas,
  type StockNegativo,
} from '@codelabs-pos/shared';
import { describe, expect, it } from 'vitest';
import { longDay, relativeMoment, shortDay } from '../../lib/dates';
import { auth, id, json, mockApi, owner, renderApp, type Handler } from '../../test-utils';

const today = dayOf(new Date());
const yesterday = addDays(today, -1);
const DAY = `from=${today}&to=${today}`;
const WEEK = `from=${addDays(today, -6)}&to=${today}`;

const hoy: ReporteVentas = {
  resumen: {
    salesCount: 62,
    totalCents: 18414000,
    averageCents: 297050,
    discountCents: 0,
    voidedCount: 1,
    voidedCents: 100000,
  },
  facturas: { authorizedCount: 59, testCount: 0, pendingCount: 2, rejectedCount: 1, noneCount: 0 },
  dias: [{ day: today, salesCount: 62, totalCents: 18414000 }],
  medios: [
    { method: 'EFECTIVO', qr: null, totalCents: 10000000 },
    { method: 'QR', qr: 'CONFIRMADO', totalCents: 8000000 },
    { method: 'QR', qr: 'MANUAL', totalCents: 414000 },
  ],
  cajeros: [],
};
const sinVentas: ReporteVentas = {
  resumen: {
    salesCount: 0,
    totalCents: 0,
    averageCents: null,
    discountCents: 0,
    voidedCount: 0,
    voidedCents: 0,
  },
  facturas: { authorizedCount: 0, testCount: 0, pendingCount: 0, rejectedCount: 0, noneCount: 0 },
  dias: [{ day: today, salesCount: 0, totalCents: 0 }],
  medios: [],
  cajeros: [],
};
const totals: Record<string, number> = { [today]: 18414000, [yesterday]: 17120000 };
const week = (byDay: Record<string, number>): ReporteVentas => ({
  ...hoy,
  dias: daysBetween(addDays(today, -6), today).map((day) => ({
    day,
    salesCount: byDay[day] ? 1 : 0,
    totalCents: byDay[day] ?? 0,
  })),
});
const productos: ReporteProductos = {
  items: ['Gaseosa', 'Alfajor', 'Agua', 'Cerveza', 'Galletitas'].map((name, index) => ({
    productoId: id(index + 1),
    name,
    quantity: '14',
    totalCents: 2520050 - index * 50,
  })),
  total: 5,
  pageSize: 50,
  totals: { productsCents: 0, saleDiscountCents: 0, totalCents: 0 },
};
const centro = { id: id(3), name: 'Centro' };
const norte = { id: id(4), name: 'Norte' };
const abierta: Caja = {
  id: id(5),
  name: 'Caja 1',
  isActive: true,
  sucursal: centro,
  isOpen: true,
  openTurno: { openedAt: `${today}T11:02:00.000Z`, openedByName: 'Carla' },
};
const cerrada: Caja = { ...abierta, id: id(6), name: 'Caja 2', isOpen: false, openTurno: null };
const cierre: Cierre = {
  id: id(8),
  sucursalName: 'Centro',
  cajaName: 'Caja 2',
  openedAt: `${yesterday}T11:00:00.000Z`,
  closedAt: `${yesterday}T22:10:00.000Z`,
  closedByName: 'Diego',
  expectedCashCents: 0,
  countedCashCents: 0,
  closingNote: null,
};
const noStock: StockNegativo = { items: [], total: 0, pageSize: 50 };
const resumenFacturas = {
  pendingCount: 0,
  oldestPendingAt: null,
  rejectedCount: 0,
  problem: null,
};

const base: Record<string, Handler> = {
  'POST /auth/refresh': () => auth(owner),
  'GET /facturacion/resumen': () => json(resumenFacturas),
  'GET /pagos/para-resolver': () => json([]),
  [`GET /reportes/ventas?${DAY}`]: () => json(hoy),
  [`GET /reportes/ventas?${WEEK}`]: () => json(week(totals)),
  [`GET /reportes/productos?${DAY}&page=1`]: () => json(productos),
  'GET /reportes/stock-negativo?page=1': () => json(noStock),
  'GET /cajas': () => json([abierta, cerrada]),
  [`GET /cierres?cajaId=${id(6)}`]: () => json([cierre]),
};
const region = async (name: string) => within(await screen.findByRole('region', { name }));

describe('Fechas de Inicio', () => {
  it('nombra los días y los momentos en hora de Argentina', () => {
    expect(longDay('2026-12-30')).toBe('Miércoles 30 de diciembre');
    expect(shortDay('2027-01-02')).toBe('Sáb 2');
    // En UTC ya es el día siguiente.
    expect(relativeMoment('2026-12-31T01:10:00Z', '2026-12-30')).toBe('hoy a las 22:10');
    expect(relativeMoment('2026-12-31T01:10:00Z', '2026-12-31')).toBe('ayer a las 22:10');
    expect(relativeMoment('2026-12-28T11:02:00Z', '2026-12-31')).toBe('el 28/12 a las 08:02');
  });
});

describe('Inicio', () => {
  it('muestra el día: ventas, semana, medios, productos y cajas', async () => {
    mockApi(base);
    renderApp('/admin');
    expect(await screen.findByRole('heading', { name: 'Hoy en Kiosco' })).toBeInTheDocument();
    expect(screen.getByText(longDay(today))).toBeInTheDocument();

    const ventas = await screen.findByLabelText('Ventas de hoy', { selector: 'dl' });
    // Los centavos se ven solo si los hay.
    expect(ventas).toHaveTextContent('Vendido hoy$ 184.140Ayer');
    expect(ventas).toHaveTextContent('Ventas621 anulada');
    expect(ventas).toHaveTextContent('Ticket promedio$ 2.970,50');
    expect(ventas).toHaveTextContent('Facturadas591 rechazada2 pendientes');

    const grafico = await screen.findByRole('img', { name: /^Ventas por día/ });
    expect(ventas).toHaveTextContent('Ayer: $ 171.200');
    const label = grafico.getAttribute('aria-label');
    expect(label).toContain(`${shortDay(addDays(today, -6))}, $ 0;`);
    expect(label).toMatch(/Hoy, \$ 184\.140$/);

    const medios = (await region('Cómo pagaron hoy')).getAllByRole('listitem');
    expect(medios.map(({ textContent }) => textContent)).toEqual([
      'Efectivo$ 100.000',
      'QR confirmado$ 80.000',
      'QR manual$ 4.140',
    ]);

    const table = await screen.findByRole('table', { name: 'Lo más vendido hoy' });
    expect(within(table).getAllByRole('row')).toHaveLength(5);
    expect(table).toHaveTextContent('Gaseosa14$ 25.200,50');
    expect(table).not.toHaveTextContent('Galletitas');

    const cajas = await region('Cajas');
    expect(await cajas.findByText('Carla, desde las 08:02')).toBeInTheDocument();
    expect(await cajas.findByText('Diego cerró ayer a las 19:10')).toBeInTheDocument();
    expect(cajas.getByText('Abierta')).toBeInTheDocument();
    expect(cajas.getByText('Cerrada')).toBeInTheDocument();

    expect(screen.queryByRole('region', { name: 'Para revisar' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('avisa lo que hay para revisar y enlaza a donde se resuelve', async () => {
    const pago: PagoParaResolver = {
      id: id(4),
      kind: 'PAGO_SIN_VENTA',
      createdAt: `${today}T12:00:00.000Z`,
      amountCents: 135000,
      sucursalName: 'Centro',
      cajaName: 'Caja 1',
      userName: 'Ana',
      ventaNumber: null,
      items: [],
      error: null,
      refundStatus: null,
    };
    const agua = { productoId: id(7), name: 'Agua', isActive: true, quantity: '-2' };
    const problem = { message: 'El certificado está vencido.', isBlocked: true };
    mockApi({
      ...base,
      'GET /facturacion/resumen': () => json({ ...resumenFacturas, rejectedCount: 1, problem }),
      'GET /pagos/para-resolver': () => json([pago, { ...pago, id: id(5) }]),
      // El mismo producto en dos sucursales es uno solo.
      'GET /reportes/stock-negativo?page=1': () =>
        json({
          items: [centro, norte].map((sucursal) => ({
            ...agua,
            sucursalId: sucursal.id,
            sucursalName: sucursal.name,
          })),
          total: 2,
          pageSize: 50,
        }),
    });
    renderApp('/admin');
    const avisos = await region('Para revisar');
    const link = async (name: string) =>
      (await avisos.findByRole('link', { name })).getAttribute('href');
    expect(await link('Ver Facturación')).toBe('/admin/facturacion');
    expect(await link('Revisar el comprobante')).toBe('/admin/facturacion');
    expect(await link('Resolver los pagos')).toBe('/admin/mercado-pago');
    expect(await link('Ver el producto')).toBe('/admin/reportes?ver=stock-negativo');
    expect(avisos.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
      'El certificado está vencido.Ver Facturación',
      'ARCA rechazó 1 comprobante.Revisar el comprobante',
      '2 pagos de Mercado Pago para resolver.Resolver los pagos',
      '1 producto con stock negativo.Ver el producto',
    ]);
  });

  const quiet: Record<string, Handler> = {
    ...base,
    [`GET /reportes/ventas?${DAY}`]: () => json(sinVentas),
    [`GET /reportes/ventas?${WEEK}`]: () => json(week({})),
    [`GET /reportes/productos?${DAY}&page=1`]: () => json({ ...productos, items: [], total: 0 }),
  };
  const activos = 'GET /productos?estado=activos&page=1';

  it('sin ventas muestra ceros y un texto claro', async () => {
    const fetchMock = mockApi({
      ...quiet,
      [activos]: () => json({ items: [], total: 40, pageSize: 50 }),
      [`GET /cierres?cajaId=${id(6)}`]: () => json([]),
    });
    renderApp('/admin');
    const ventas = await screen.findByLabelText('Ventas de hoy', { selector: 'dl' });
    expect(ventas).toHaveTextContent('Vendido hoy$ 0');
    expect(ventas).toHaveTextContent('Todavía no hubo ventas hoy.');
    expect(ventas).toHaveTextContent('Ticket promedio—');
    expect(screen.getByText('Todavía no hubo cobros hoy.')).toBeInTheDocument();
    expect(
      await screen.findByText('Todavía no se vendió ningún producto hoy.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Todavía no se usó')).toBeInTheDocument();
    await screen.findByRole('img', { name: /^Ventas por día/ });
    expect(fetchMock.mock.calls.map(([url]) => url)).toContain(
      '/api/productos?estado=activos&page=1',
    );
    expect(screen.queryByRole('link', { name: 'Nuevo producto' })).toBeNull();
  });

  it('sin productos dice cómo cargarlos o importarlos', async () => {
    mockApi({ ...quiet, [activos]: () => json({ items: [], total: 0, pageSize: 50 }) });
    renderApp('/admin');
    const nuevo = await screen.findByRole('link', { name: 'Nuevo producto' });
    expect(nuevo).toHaveAttribute('href', '/admin/productos/nuevo');
    expect(screen.getByRole('link', { name: 'Importar desde Excel' })).toHaveAttribute(
      'href',
      '/admin/importar',
    );
  });

  it('el selector de sucursal filtra ventas, stock y cajas', async () => {
    const sucursal = { address: null, isActive: true, salesPoint: null };
    const filter = `sucursalId=${norte.id}`;
    mockApi({
      ...base,
      'POST /auth/refresh': () => auth({ ...owner, canChangeSucursal: true }),
      'GET /sucursales': () =>
        json([
          { ...sucursal, ...centro },
          { ...sucursal, ...norte },
        ]),
      'GET /cajas': () => json([abierta, { ...abierta, id: id(9), sucursal: norte }]),
      [`GET /reportes/ventas?${DAY}&${filter}`]: () =>
        json({ ...hoy, resumen: { ...hoy.resumen, totalCents: 500000 } }),
      [`GET /reportes/ventas?${WEEK}&${filter}`]: () => json(week(totals)),
      [`GET /reportes/productos?${DAY}&${filter}&page=1`]: () => json(productos),
      [`GET /reportes/stock-negativo?${filter}&page=1`]: () => json(noStock),
    });
    renderApp('/admin');
    const cajas = await region('Cajas');
    expect(await cajas.findByText('Centro · Caja 1')).toBeInTheDocument();
    expect(cajas.getByText('Norte · Caja 1')).toBeInTheDocument();

    fireEvent.change(await screen.findByLabelText('Sucursal'), { target: { value: norte.id } });
    expect(await screen.findByText('$ 5.000')).toBeInTheDocument();
    expect(cajas.getAllByRole('listitem')).toHaveLength(1);
    expect(cajas.getByText('Caja 1')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('un encargado con sucursal asignada ve solo sus cajas y no elige sucursal', async () => {
    mockApi({
      ...base,
      'POST /auth/refresh': () =>
        auth({ ...owner, user: { ...owner.user, role: 'ENCARGADO' }, sucursal: centro }),
      'GET /cajas': () =>
        json([abierta, { ...abierta, id: id(9), sucursal: norte, openTurno: null }]),
    });
    renderApp('/admin');
    const cajas = await region('Cajas');
    expect(await cajas.findByText('Carla, desde las 08:02')).toBeInTheDocument();
    expect(cajas.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByLabelText('Sucursal')).toBeNull();
  });

  it('si falla un dato, el resto se ve igual', async () => {
    mockApi({
      ...base,
      [`GET /reportes/productos?${DAY}&page=1`]: () => json({ message: 'No se pudo' }, 409),
    });
    renderApp('/admin');
    const block = await region('Lo más vendido hoy');
    expect(await block.findByRole('alert')).toHaveTextContent('No se pudo');
    expect(await screen.findByText('Carla, desde las 08:02')).toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});
