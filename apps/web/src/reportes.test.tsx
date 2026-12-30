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
import { periodText } from './lib/dates';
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
const choosePeriod = async (name: string) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const openTab = async (name: string | RegExp) => {
  const tab = await screen.findByRole('tab', { name });
  fireEvent.click(tab);
  expect(tab).toHaveAttribute('aria-selected', 'true');
};

describe('Períodos', () => {
  it('usa el día de Argentina y no el de UTC', () => {
    // 22:30 del 1 de marzo en Argentina; en UTC ya es 2.
    const now = new Date('2026-03-02T01:30:00Z');
    expect(periodDays('HOY', now)).toEqual({ from: '2026-03-01', to: '2026-03-01' });
    expect(periodDays('AYER', now)).toEqual({ from: '2026-02-28', to: '2026-02-28' });
    expect(periodDays('SEMANA', now)).toEqual({ from: '2026-02-23', to: '2026-03-01' });
    expect(periodDays('MES', now)).toEqual({ from: '2026-03-01', to: '2026-03-01' });
  });

  it('nombra el período, con el año solo si hace falta', () => {
    const text = (from: string, to: string) => periodText(from, to, '2026-12-30');
    expect(text('2026-12-30', '2026-12-30')).toBe('Miércoles 30 de diciembre');
    expect(text('2026-12-24', '2026-12-30')).toBe('Del jueves 24 al miércoles 30 de diciembre');
    expect(text('2026-11-30', '2026-12-01')).toBe(
      'Del lunes 30 de noviembre al martes 1 de diciembre',
    );
    expect(text('2025-12-01', '2025-12-02')).toBe('Del lunes 1 al martes 2 de diciembre de 2025');
    expect(text('2025-12-31', '2026-01-01')).toBe(
      'Del miércoles 31 de diciembre de 2025 al jueves 1 de enero de 2026',
    );
  });
});

describe('Reportes', () => {
  it('muestra lo de hoy al entrar', async () => {
    mockApi(base);
    renderApp('/admin/reportes');
    const resumen = await screen.findByLabelText('Resumen');
    expect(resumen).toHaveTextContent('Total vendido$ 4.690,003 ventas');
    expect(resumen).toHaveTextContent('Ticket promedio$ 1.563,33');
    expect(resumen).toHaveTextContent('Anuladas1$ 1.000,00');
    expect(resumen).toHaveTextContent('Descuentos$ 310,00');
    expect(resumen).toHaveTextContent('Facturadas12 pendientes1 de prueba');
    // Lo que está en cero no se nombra.
    expect(resumen).not.toHaveTextContent('rechazada');
    expect(resumen).not.toHaveTextContent('sin factura');
    expect(screen.getByRole('link', { name: 'Ver en Facturación' })).toBeInTheDocument();

    expect(cells(screen.getByRole('table', { name: 'Ventas por medio de pago' }))).toEqual([
      ['Efectivo', '$ 3.000,00'],
      ['QR confirmado', '$ 1.000,00'],
      ['QR manual', '$ 690,00'],
    ]);
    expect(cells(screen.getByRole('table', { name: 'Ventas por cajero' }))).toEqual([
      ['Carla', '3', '$ 1.563,33', '1', '$ 4.690,00'],
    ]);
    // Con un solo día no hay nada para comparar.
    expect(screen.queryByText('Por día')).not.toBeInTheDocument();

    await openTab('Productos');
    expect(cells(await screen.findByRole('table', { name: 'Ventas por producto' }))).toEqual([
      ['Alfajor', '5', '$ 4.700,00'],
    ]);
    expect(screen.getByLabelText('Total por producto')).toHaveTextContent('-$ 10,00');
    await openTab('Stock negativo (1)');
    expect(cells(await screen.findByRole('table', { name: 'Stock negativo' }))).toEqual([
      ['Agua · Desactivado', 'Centro', '-2,5'],
    ]);
  });

  it('cuenta las facturas rechazadas y las ventas sin factura', async () => {
    const facturas = { ...reporte.facturas, pendingCount: 0, rejectedCount: 1, noneCount: 4 };
    mockApi({ ...base, [`GET /reportes/ventas?${DAY}`]: () => json({ ...reporte, facturas }) });
    renderApp('/admin/reportes');
    expect(await screen.findByLabelText('Resumen')).toHaveTextContent(
      'Facturadas11 rechazada1 de prueba4 sin factura',
    );
    expect(screen.getByRole('link', { name: 'Ver en Facturación' })).toBeInTheDocument();
  });

  it('la pestaña se puede enlazar y se cambia con las flechas', async () => {
    mockApi(base);
    const router = renderApp('/admin/reportes?ver=stock-negativo');
    expect(await screen.findByRole('table', { name: 'Stock negativo' })).toBeInTheDocument();
    const stockTab = screen.getByRole('tab', { name: 'Stock negativo (1)' });
    expect(screen.getByRole('tabpanel', { name: 'Stock negativo (1)' })).toBeInTheDocument();

    fireEvent.keyDown(stockTab, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Productos' })).toHaveFocus();
    expect(router.state.location.search).toBe('?ver=productos');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Productos' }), { key: 'ArrowRight' });
    expect(stockTab).toHaveFocus();
    // Después de la última sigue la primera.
    fireEvent.keyDown(stockTab, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'Ventas' })).toHaveFocus();
    expect(await screen.findByLabelText('Resumen')).toBeInTheDocument();
  });

  it('en un período sin ventas lo dice, y el stock sigue a la vista', async () => {
    const range = `from=${yesterday}&to=${yesterday}`;
    mockApi({
      ...base,
      [`GET /reportes/ventas?${range}`]: () => json(empty),
      [`GET /reportes/productos?${range}&page=1`]: () => json(noProductos),
    });
    renderApp('/admin/reportes');
    await choosePeriod('Ayer');
    expect(await screen.findByText('No hubo ventas en este período.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ayer' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Por cajero')).not.toBeInTheDocument();
    await openTab('Productos');
    expect(await screen.findByText('No hubo ventas en este período.')).toBeInTheDocument();
    await openTab('Stock negativo (1)');
    expect(await screen.findByText('Agua')).toBeInTheDocument();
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
    await choosePeriod('Fechas');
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

    // El stock no depende del período.
    await openTab('Stock negativo (1)');
    expect(await screen.findByText('Agua')).toBeInTheDocument();
    await openTab('Ventas');

    set(from, '2026-12-17');
    const table = await screen.findByRole('table', { name: 'Ventas por día' });
    expect(cells(table)).toEqual([
      ['Vie 18', '', '2', '$ 2.000,00'],
      ['Jue 17', '', '1', '$ 1.000,00'],
    ]);
    const bars = [...table.querySelectorAll<HTMLElement>('[style]')];
    expect(bars.map(({ style }) => style.width)).toEqual(['100%', '50%']);
  });

  it('busca un producto sin mostrar los totales del período', async () => {
    mockApi({
      ...base,
      [`GET /reportes/productos?${DAY}&q=agua&page=1`]: () =>
        json({ ...productos, items: [], total: 0 }),
    });
    renderApp('/admin/reportes?ver=productos');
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
    await openTab('Stock negativo');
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
