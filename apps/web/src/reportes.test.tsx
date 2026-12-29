import { fireEvent, screen, within } from '@testing-library/react';
import {
  addDays,
  dayOf,
  type ReporteProductos,
  type ReporteVentas,
  type StockNegativo,
  type SessionInfo,
} from '@codelabs-pos/shared';
import { describe, expect, it } from 'vitest';
import { periodDays } from './lib/periods';
import { auth, id, json, mockApi, owner, renderApp, type Handler } from './test-utils';

const today = dayOf(new Date());
const yesterday = addDays(today, -1);
const DAY = `from=${today}&to=${today}`;

const reporte: ReporteVentas = {
  resumen: {
    salesCount: 3,
    totalCents: 469000,
    averageCents: 156333,
    discountCents: 31000,
    voidedCount: 1,
    voidedCents: 100000,
  },
  facturas: {
    authorizedCount: 1,
    testCount: 1,
    pendingCount: 2,
    rejectedCount: 0,
    noneCount: 0,
  },
  dias: [{ day: today, salesCount: 3, totalCents: 469000 }],
  medios: [
    { method: 'EFECTIVO', qr: null, totalCents: 300000 },
    { method: 'QR', qr: 'CONFIRMADO', totalCents: 100000 },
    { method: 'QR', qr: 'MANUAL', totalCents: 69000 },
  ],
  cajeros: [
    {
      usuarioId: id(1),
      name: 'Carla',
      salesCount: 3,
      totalCents: 469000,
      averageCents: 156333,
      voidedCount: 1,
    },
  ],
};
const empty: ReporteVentas = {
  resumen: {
    salesCount: 0,
    totalCents: 0,
    averageCents: null,
    discountCents: 0,
    voidedCount: 0,
    voidedCents: 0,
  },
  facturas: { authorizedCount: 0, testCount: 0, pendingCount: 0, rejectedCount: 0, noneCount: 0 },
  dias: [{ day: yesterday, salesCount: 0, totalCents: 0 }],
  medios: [],
  cajeros: [],
};
const productos: ReporteProductos = {
  items: [{ productoId: id(7), name: 'Alfajor', quantity: '5', totalCents: 470000 }],
  total: 1,
  pageSize: 50,
  totals: { productsCents: 470000, saleDiscountCents: 1000, totalCents: 469000 },
};
const noProductos: ReporteProductos = {
  ...productos,
  items: [],
  total: 0,
  totals: { productsCents: 0, saleDiscountCents: 0, totalCents: 0 },
};
const stock: StockNegativo = {
  items: [
    {
      productoId: id(7),
      name: 'Agua',
      isActive: false,
      sucursalId: id(3),
      sucursalName: 'Centro',
      quantity: '-2.5',
    },
  ],
  total: 1,
  pageSize: 50,
};

const base: Record<string, Handler> = {
  'POST /auth/refresh': () => auth(owner),
  'GET /facturacion/resumen': () =>
    json({ pendingCount: 0, oldestPendingAt: null, rejectedCount: 0, problem: null }),
  'GET /pagos/para-resolver': () => json([]),
  [`GET /reportes/ventas?${DAY}`]: () => json(reporte),
  [`GET /reportes/productos?${DAY}&page=1`]: () => json(productos),
  'GET /reportes/stock-negativo?page=1': () => json(stock),
};

const cells = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );
const choosePeriod = async (value: string) =>
  fireEvent.change(await screen.findByLabelText('Período'), { target: { value } });

describe('Períodos', () => {
  it('usa el día de Argentina y no el de UTC', () => {
    // 22:30 del 1 de marzo en Argentina; en UTC ya es 2.
    const now = new Date('2026-03-02T01:30:00Z');
    expect(periodDays('HOY', now)).toEqual({ from: '2026-03-01', to: '2026-03-01' });
    expect(periodDays('AYER', now)).toEqual({ from: '2026-02-28', to: '2026-02-28' });
    expect(periodDays('SEMANA', now)).toEqual({ from: '2026-02-23', to: '2026-03-01' });
    expect(periodDays('MES', now)).toEqual({ from: '2026-03-01', to: '2026-03-01' });
  });
});

describe('Reportes', () => {
  it('muestra lo de hoy al entrar', async () => {
    mockApi(base);
    renderApp('/admin/reportes');
    const resumen = await screen.findByLabelText('Resumen');
    expect(resumen).toHaveTextContent('Total vendido$ 4.690,00');
    expect(resumen).toHaveTextContent('Ticket promedio$ 1.563,33');
    expect(resumen).toHaveTextContent('Anuladas1$ 1.000,00');
    const facturas = screen.getByLabelText('Facturación de las ventas');
    expect(facturas).toHaveTextContent('Facturadas11 de prueba');
    expect(facturas).toHaveTextContent('Factura pendiente2');
    expect(facturas).toHaveTextContent('Factura rechazada0');
    expect(facturas).not.toHaveTextContent('Sin factura');
    expect(screen.getByRole('link', { name: 'Ver en Facturación' })).toBeInTheDocument();

    expect(cells(screen.getByRole('table', { name: 'Ventas por medio de pago' }))).toEqual([
      ['Efectivo', '$ 3.000,00'],
      ['QR confirmado', '$ 1.000,00'],
      ['QR manual', '$ 690,00'],
    ]);
    expect(cells(screen.getByRole('table', { name: 'Ventas por cajero' }))).toEqual([
      ['Carla', '3', '$ 1.563,33', '1', '$ 4.690,00'],
    ]);
    expect(cells(await screen.findByRole('table', { name: 'Ventas por producto' }))).toEqual([
      ['Alfajor', '5', '$ 4.700,00'],
    ]);
    expect(screen.getByLabelText('Total por producto')).toHaveTextContent('-$ 10,00');
    expect(cells(await screen.findByRole('table', { name: 'Stock negativo' }))).toEqual([
      ['Agua · Desactivado', 'Centro', '-2,5'],
    ]);
    // Con un solo día no hay nada para comparar.
    expect(screen.queryByText('Por día')).not.toBeInTheDocument();
  });

  it('en un período sin ventas lo dice, y el stock sigue a la vista', async () => {
    const range = `from=${yesterday}&to=${yesterday}`;
    mockApi({
      ...base,
      [`GET /reportes/ventas?${range}`]: () => json(empty),
      [`GET /reportes/productos?${range}&page=1`]: () => json(noProductos),
    });
    renderApp('/admin/reportes');
    await choosePeriod('AYER');
    expect(await screen.findByText('No hubo ventas en este período.')).toBeInTheDocument();
    expect(await screen.findByText('Agua')).toBeInTheDocument();
    expect(screen.queryByText('Por cajero')).not.toBeInTheDocument();
  });

  it('con fechas a elección avisa si están mal, sin pedir nada, y compara los días', async () => {
    const range = 'from=2026-12-17&to=2026-12-18';
    const fetchMock = mockApi({
      ...base,
      [`GET /reportes/ventas?${range}`]: () =>
        json({
          ...reporte,
          dias: [
            { day: '2026-12-17', salesCount: 1, totalCents: 100000 },
            { day: '2026-12-18', salesCount: 2, totalCents: 200000 },
          ],
        }),
      [`GET /reportes/productos?${range}&page=1`]: () => json(productos),
    });
    renderApp('/admin/reportes');
    await choosePeriod('FECHAS');
    const from = screen.getByLabelText('Desde');
    const to = screen.getByLabelText('Hasta');
    expect(from).toHaveValue(today);

    const set = (input: HTMLElement, value: string) =>
      fireEvent.change(input, { target: { value } });
    set(from, '');
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí las dos fechas');
    set(to, '2026-12-18');
    set(from, '2026-12-19');
    expect(screen.getByRole('alert')).toHaveTextContent('tiene que ser anterior');
    set(from, '2024-01-01');
    expect(screen.getByRole('alert')).toHaveTextContent('hasta un año');
    expect(fetchMock.mock.calls.filter(([url]) => url.includes('2024-01-01'))).toEqual([]);

    set(from, '2026-12-17');
    const table = await screen.findByRole('table', { name: 'Ventas por día' });
    expect(cells(table)).toEqual([
      ['17/12/2026', '', '1', '$ 1.000,00'],
      ['18/12/2026', '', '2', '$ 2.000,00'],
    ]);
    const bars = [...table.querySelectorAll<HTMLElement>('[style]')];
    expect(bars.map(({ style }) => style.width)).toEqual(['50%', '100%']);
  });

  it('busca un producto sin mostrar los totales del período', async () => {
    mockApi({
      ...base,
      [`GET /reportes/productos?${DAY}&q=agua&page=1`]: () =>
        json({ ...productos, items: [], total: 0 }),
    });
    renderApp('/admin/reportes');
    fireEvent.change(await screen.findByLabelText('Buscar'), { target: { value: ' agua ' } });
    expect(await screen.findByText('No hay productos para mostrar.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Total por producto')).not.toBeInTheDocument();
  });

  it('filtra por sucursal cuando se puede elegir', async () => {
    const session: SessionInfo = { ...owner, canChangeSucursal: true };
    const sucursal = {
      id: id(3),
      name: 'Centro',
      address: null,
      isActive: true,
      salesPoint: null,
    };
    const filter = `sucursalId=${id(4)}`;
    mockApi({
      ...base,
      'POST /auth/refresh': () => auth(session),
      'GET /sucursales': () => json([sucursal, { ...sucursal, id: id(4), name: 'Norte' }]),
      [`GET /reportes/ventas?${DAY}&${filter}`]: () => json(empty),
      [`GET /reportes/productos?${DAY}&${filter}&page=1`]: () => json(noProductos),
      [`GET /reportes/stock-negativo?${filter}&page=1`]: () =>
        json({ items: [], total: 0, pageSize: 50 }),
    });
    renderApp('/admin/reportes');
    fireEvent.change(await screen.findByLabelText('Sucursal'), { target: { value: id(4) } });
    expect(await screen.findByText('No hubo ventas en este período.')).toBeInTheDocument();
    expect(await screen.findByText('No hay productos con stock negativo.')).toBeInTheDocument();
  });

  it('muestra los errores de la api', async () => {
    mockApi({
      ...base,
      [`GET /reportes/ventas?${DAY}`]: () => json({ message: 'No se pudo' }, 409),
    });
    renderApp('/admin/reportes');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo');
  });
});
