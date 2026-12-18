import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  CreateVentaInput,
  PosProducto,
  PosStatus,
  SessionInfo,
  TurnoSummary,
  Venta,
} from '@codelabs-pos/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { auth, id, json, mockApi, owner, renderApp, type Handler } from '../test-utils';

const caja = { id: id(5), name: 'Caja 1' };
const status: PosStatus = {
  caja,
  cajas: [caja],
  turno: { id: id(6), openedAt: '2026-12-18T12:00:00.000Z', openedByName: 'Ana' },
  ticketWidthMm: 58,
  maxDiscountPercent: null,
};
const coca: PosProducto = {
  id: id(7),
  name: 'Coca',
  priceCents: 135000,
  codes: ['779'],
  stock: '3',
};
const venta: Venta = {
  id: id(8),
  number: 12,
  createdAt: '2026-12-18T12:00:00.000Z',
  userName: 'Ana',
  totalCents: 135000,
  payments: [{ method: 'EFECTIVO', amountCents: 135000, receivedCents: 200000 }],
  voided: null,
  comercioName: 'Kiosco',
  sucursalName: 'Centro',
  sucursalAddress: null,
  items: [
    { name: 'Coca', quantity: '1', unitPriceCents: 135000, discountCents: 0, totalCents: 135000 },
  ],
  subtotalCents: 135000,
  discountCents: 0,
  changeCents: 65000,
};
const base: Record<string, Handler> = {
  'POST /auth/refresh': () => auth(owner),
  'GET /pos/estado': () => json(status),
  'GET /productos/codigo/779': () => json(coca),
  [`GET /productos/carrito?ids=${coca.id}`]: () => json([coca]),
};
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as CreateVentaInput;

const search = () => screen.findByLabelText('Buscar producto o escanear código');
const scan = async (code: string) => {
  const input = await search();
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: 'Enter' });
};
const press = (key: string) => fireEvent.keyDown(document.body, { key });
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe('Pantalla de venta', () => {
  it('un escaneo y F9 cobran justo en efectivo, una sola vez', async () => {
    const sent: CreateVentaInput[] = [];
    mockApi({
      ...base,
      'POST /ventas': (init) => {
        sent.push(bodyOf(init));
        return json(venta, 201);
      },
    });
    renderApp('/pos');
    await scan('779');
    expect(await screen.findByText('Coca')).toBeInTheDocument();
    expect(await search()).toHaveValue('');
    press('F9');
    press('F9');
    expect(await screen.findByText('Venta N.º 12 cobrada')).toBeInTheDocument();
    expect(sent).toEqual([
      {
        requestId: expect.any(String) as string,
        items: [{ productoId: coca.id, quantity: '1', unitPriceCents: 135000, discount: null }],
        discount: null,
        payments: [{ method: 'EFECTIVO', amountCents: 135000 }],
      },
    ]);
    expect(screen.getByText('Escaneá el primer producto.')).toBeInTheDocument();
  });

  it('suma cantidades, calcula el vuelto y no cobra si falta plata', async () => {
    mockApi(base);
    renderApp('/pos');
    await scan('779');
    await screen.findByText('Coca');
    await scan('779');
    await waitFor(() => expect(screen.getByLabelText('Cantidad de Coca')).toHaveValue('2'));

    type(/^Paga con/, '2000');
    expect(screen.getByText(/Faltan/)).toHaveTextContent('$ 700,00');
    expect(screen.getByRole('button', { name: 'Cobrar (F9)' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '$ 5.000' }));
    expect(screen.getByText(/Vuelto/)).toHaveTextContent('$ 2.300,00');
  });

  it('un código desconocido avisa y deja seguir vendiendo', async () => {
    mockApi({
      ...base,
      'GET /productos/codigo/123': () => json({ message: 'No hay un producto.' }, 404),
    });
    renderApp('/pos');
    await scan('123');
    expect(await screen.findByRole('alert')).toHaveTextContent('No encontramos "123"');
    await scan('779');
    expect(await screen.findByText('Coca')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('si se corta la conexión al cobrar, reintenta con el mismo identificador, aun recargando', async () => {
    const sent: CreateVentaInput[] = [];
    let isOnline = false;
    mockApi({
      ...base,
      'POST /ventas': (init) => {
        sent.push(bodyOf(init));
        if (!isOnline) throw new TypeError('Failed to fetch');
        return json(venta, 201);
      },
    });
    renderApp('/pos');
    await scan('779');
    await screen.findByText('Coca');
    press('F9');
    expect(await screen.findByText(/No sabemos si la venta se guardó/)).toBeInTheDocument();
    press('F9');
    expect(sent).toHaveLength(1);

    document.body.innerHTML = '';
    renderApp('/pos');
    isOnline = true;
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Venta N.º 12 cobrada')).toBeInTheDocument();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });

  it('si cambió un precio no cobra, avisa y actualiza el total', async () => {
    let isChanged = false;
    mockApi({
      ...base,
      [`GET /productos/carrito?ids=${coca.id}`]: () =>
        json([{ ...coca, priceCents: isChanged ? 150000 : 135000 }]),
      'POST /ventas': () => {
        isChanged = true;
        return json({ message: 'Cambió el precio de "Coca".' }, 409);
      },
    });
    renderApp('/pos');
    await scan('779');
    await screen.findByText('Coca');
    press('F9');
    expect(await screen.findByRole('alert')).toHaveTextContent('Cambió el precio de "Coca".');
    await waitFor(() => expect(screen.getAllByText('$ 1.500,00').length).toBeGreaterThan(1));
    expect(screen.getByRole('button', { name: 'Cobrar (F9)' })).toBeEnabled();
  });

  it('F8 descuenta, F4 va a la cantidad y Esc pide confirmar antes de cancelar', async () => {
    mockApi(base);
    renderApp('/pos');
    await scan('779');
    await screen.findByText('Coca');
    press('F4');
    expect(screen.getByLabelText('Cantidad de Coca')).toHaveFocus();

    press('F8');
    type('Valor', '10');
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(await screen.findByText('$ 1.215,00')).toBeInTheDocument();

    press('Escape');
    expect(screen.getByText('¿Cancelar esta venta?')).toBeInTheDocument();
    press('Escape');
    expect(screen.queryByText('¿Cancelar esta venta?')).toBeNull();
    press('Escape');
    fireEvent.click(screen.getByRole('button', { name: 'Sí, cancelar' }));
    expect(screen.getByText('Escaneá el primer producto.')).toBeInTheDocument();
  });

  it('F2 abre la lista, también desde Ventas, y se elige con flechas y Enter', async () => {
    const agua = { ...coca, id: id(9), name: 'Agua' };
    mockApi({
      ...base,
      'GET /productos/buscar?q=': () => json([agua, coca]),
      'GET /ventas': () => json([]),
    });
    renderApp('/pos');
    const input = await search();
    press('F2');
    expect(await screen.findByRole('button', { name: /Agua/ })).toBeInTheDocument();
    press('Escape');
    expect(screen.queryByRole('button', { name: /Agua/ })).toBeNull();
    expect(input).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'Ventas' }));
    await screen.findByText('Todavía no hay ventas en este turno.');
    press('F2');
    await screen.findByRole('button', { name: /Agua/ });
    const down = async () => fireEvent.keyDown(await search(), { key: 'ArrowDown' });
    await down();
    await down();
    fireEvent.keyDown(await search(), { key: 'Enter' });
    expect(await screen.findByLabelText('Cantidad de Coca')).toHaveValue('1');
    expect(screen.queryByRole('button', { name: /Agua/ })).toBeNull();
  });

  it('imprime el ticket con el ancho del comercio y lo saca de la página', async () => {
    let page: string | undefined;
    let ticket = '';
    vi.stubGlobal('print', () => {
      page = [...document.querySelectorAll('style')].at(-1)?.textContent ?? '';
      ticket = document.querySelector('.ticket')?.textContent ?? '';
    });
    mockApi({ ...base, 'POST /ventas': () => json(venta, 201) });
    renderApp('/pos');
    fireEvent.click(await screen.findByLabelText('Imprimir siempre el ticket'));
    await scan('779');
    await screen.findByText('Coca');
    press('F9');
    await waitFor(() => expect(page).toContain('58mm'));
    expect(ticket).toContain('Venta N.º 12');
    expect(ticket).toContain('No válido como factura');
    await waitFor(() => expect(document.querySelector('.ticket')).toBeNull());
  });
});

describe('Caja', () => {
  it('cerrada pide el efectivo inicial, y abierta muestra la venta', async () => {
    let sent: unknown;
    mockApi({
      ...base,
      'GET /pos/estado': () => json({ ...status, turno: null }),
      'POST /turnos': (init) => {
        sent = JSON.parse(String(init.body));
        return json(status, 201);
      },
    });
    renderApp('/pos');
    await screen.findByText('Caja 1 está cerrada');
    type(/^Efectivo inicial/, '5.000,50');
    fireEvent.click(screen.getByRole('button', { name: 'Abrir caja' }));
    expect(await search()).toBeInTheDocument();
    expect(sent).toEqual({ initialCashCents: 500050 });
  });

  it('al cerrar muestra la diferencia', async () => {
    let isOpen = true;
    const turno: TurnoSummary = {
      id: id(6),
      cajaName: 'Caja 1',
      openedAt: '2026-12-18T12:00:00.000Z',
      openedByName: 'Ana',
      closedAt: null,
      closedByName: null,
      initialCashCents: 100000,
      expectedCashCents: 235000,
      countedCashCents: null,
      salesCount: 1,
      voidedCount: 0,
      totals: [{ method: 'EFECTIVO', amountCents: 135000 }],
    };
    mockApi({
      ...base,
      'GET /pos/estado': () => json(isOpen ? status : { ...status, turno: null }),
      'GET /turnos/actual': () => json(turno),
      'POST /turnos/cerrar': () => {
        isOpen = false;
        return json({
          ...turno,
          closedAt: '2026-12-18T20:00:00.000Z',
          closedByName: 'Ana',
          countedCashCents: 230000,
        });
      },
    });
    renderApp('/pos');
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar caja' }));
    const input = await screen.findByLabelText(/^Efectivo contado/);
    fireEvent.change(input, { target: { value: '2300' } });
    const form = input.closest('form') as HTMLFormElement;
    fireEvent.click(within(form).getByRole('button', { name: 'Cerrar caja' }));
    expect(await screen.findByText('Faltan $ 50,00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(await screen.findByText('Caja 1 está cerrada')).toBeInTheDocument();
  });

  it('el cajero no ve el botón de anular; el encargado sí', async () => {
    const { voided, number, createdAt, userName, totalCents, payments } = venta;
    const summary = { id: venta.id, voided, number, createdAt, userName, totalCents, payments };
    const open = async (role: SessionInfo['user']['role']) => {
      mockApi({
        ...base,
        'POST /auth/refresh': () =>
          auth({ ...owner, isPinMode: true, user: { ...owner.user, role } }),
        'GET /ventas': () => json([summary]),
      });
      renderApp('/pos');
      fireEvent.click(await screen.findByRole('button', { name: 'Ventas' }));
      await screen.findByText(/Venta N.º 12/);
    };
    await open('CAJERO');
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
    document.body.innerHTML = '';
    await open('ENCARGADO');
    expect(screen.getByRole('button', { name: 'Anular' })).toBeInTheDocument();
  });
});
