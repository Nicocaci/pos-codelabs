import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  CashMovement,
  CierreDetail,
  CobroQr,
  CreateVentaInput,
  PosProducto,
  PosStatus,
  SessionInfo,
  TurnoSummary,
  Venta,
  VentaSummary,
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
  isInvoicing: false,
  isQrAutomatic: false,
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
  qr: null,
  devolucion: null,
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
  factura: null,
  notaCredito: null,
};
/** Lo que trae cada fila de la lista de ventas. */
const toSummary = ({
  id,
  number,
  createdAt,
  userName,
  totalCents,
  payments,
  qr,
  devolucion,
  voided,
}: Venta): VentaSummary => ({
  id,
  number,
  createdAt,
  userName,
  totalCents,
  payments,
  qr,
  devolucion,
  voided,
});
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

    type('¿Con cuánto paga?', '2000');
    expect(screen.getByText(/Faltan/)).toHaveTextContent(/\$ 700$/);
    expect(screen.getByRole('button', { name: 'Cobrar $ 2.700' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '$ 5.000' }));
    expect(screen.getByText(/Vuelto/)).toHaveTextContent(/\$ 2\.300$/);
  });

  it('los botones suman y restan de a uno, y no bajan de la última unidad', async () => {
    mockApi(base);
    renderApp('/pos');
    await scan('779');
    await screen.findByText('Coca');
    const minus = () => screen.getByRole('button', { name: 'Restar uno a Coca' });
    expect(minus()).toBeDisabled();
    expect(screen.getByText('1 unidad')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sumar uno a Coca' }));
    expect(screen.getByLabelText('Cantidad de Coca')).toHaveValue('2');
    expect(screen.getByText('2 unidades')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cobrar $ 2.700' })).toBeEnabled();
    expect(await search()).toHaveFocus();
    fireEvent.click(minus());
    expect(screen.getByLabelText('Cantidad de Coca')).toHaveValue('1');

    // Con decimales se resta igual, mientras quede algo para vender.
    const quantity = screen.getByLabelText('Cantidad de Coca');
    fireEvent.change(quantity, { target: { value: '1,5' } });
    fireEvent.blur(quantity);
    fireEvent.click(minus());
    expect(screen.getByLabelText('Cantidad de Coca')).toHaveValue('0,5');
    expect(minus()).toBeDisabled();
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
    await waitFor(() => expect(screen.getAllByText('$ 1.500').length).toBeGreaterThan(1));
    expect(screen.getByRole('button', { name: 'Cobrar $ 1.500' })).toBeEnabled();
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
    const cobro = within(screen.getByRole('region', { name: 'Cobro' }));
    expect(await cobro.findByText('$ 1.215')).toBeInTheDocument();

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

    fireEvent.click(screen.getByRole('button', { name: 'Ventas del turno' }));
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

describe('Cobro con QR automático', () => {
  const pending: CobroQr = {
    id: id(4),
    status: 'PENDIENTE',
    amountCents: 135000,
    qrData: '00020101021243650016COM.MERCADOLIBRE',
    secondsLeft: 299,
    isTest: true,
    error: null,
    venta: null,
  };
  const paid: CobroQr = {
    ...pending,
    status: 'PAGADO',
    venta: {
      ...venta,
      payments: [{ method: 'QR', amountCents: 135000, receivedCents: 135000 }],
      changeCents: 0,
      qr: 'CONFIRMADO',
    },
  };
  /** La api con Mercado Pago conectado. `server.cobro` es lo que responde al consultar. */
  const mockQr = (handlers: Record<string, Handler> = {}) => {
    const server = { cobro: pending, sent: [] as CreateVentaInput[] };
    mockApi({
      ...base,
      'GET /pos/estado': () => json({ ...status, isQrAutomatic: true }),
      'GET /pagos/qr': () => json({ cobro: null }),
      'POST /pagos/qr': (init) => {
        server.sent.push(bodyOf(init));
        return json(server.cobro, 201);
      },
      [`GET /pagos/qr/${pending.id}`]: () => json(server.cobro),
      ...handlers,
    });
    return server;
  };
  const showQr = async () => {
    renderApp('/pos');
    await scan('779');
    await screen.findByText('Coca');
    fireEvent.click(screen.getByRole('button', { name: 'QR' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar QR' }));
  };
  const nextPoll = { timeout: 4000 };

  it('muestra el QR, espera el pago y termina la venta sola', async () => {
    const server = mockQr();
    await showQr();
    expect(await screen.findByRole('img', { name: 'Código QR para pagar' })).toBeInTheDocument();
    expect(screen.getByText('4:59')).toBeInTheDocument();
    expect(screen.getByText(/sin dinero real/)).toBeInTheDocument();
    expect(server.sent[0]?.payments).toEqual([{ method: 'QR', amountCents: 135000 }]);
    // Con el QR en pantalla el carrito no se toca.
    expect(screen.getByRole('button', { name: 'Quitar Coca' })).toBeDisabled();

    server.cobro = paid;
    expect(await screen.findByText('Venta N.º 12 cobrada', {}, nextPoll)).toBeInTheDocument();
    expect(screen.getByText('Escaneá el primer producto.')).toBeInTheDocument();
  });

  it('al recargar sigue esperando el mismo cobro', async () => {
    const server = mockQr();
    await showQr();
    await screen.findByRole('img', { name: 'Código QR para pagar' });
    document.body.innerHTML = '';
    server.cobro = paid;
    renderApp('/pos');
    expect(await screen.findByText('Venta N.º 12 cobrada')).toBeInTheDocument();
    expect(server.sent).toHaveLength(1);
  });

  it('al reabrir la caja aparece el QR que quedó en curso y se puede cancelar', async () => {
    const server = mockQr({
      'GET /pagos/qr': () => json({ cobro: pending }),
      [`POST /pagos/qr/${pending.id}/cancelar`]: () => json({ ...pending, status: 'CANCELADO' }),
    });
    renderApp('/pos');
    expect(await screen.findByText(/Quedó un QR sin terminar/)).toBeInTheDocument();
    await screen.findByRole('img', { name: 'Código QR para pagar' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar el QR' }));
    await waitFor(() => expect(screen.queryByText(/Quedó un QR sin terminar/)).toBeNull());
    expect(server.sent).toHaveLength(0);
  });

  it('el QR recuperado se puede dejar atrás, y si se paga no toca la venta empezada', async () => {
    const server = mockQr({ 'GET /pagos/qr': () => json({ cobro: pending }) });
    renderApp('/pos');
    await screen.findByText(/Quedó un QR sin terminar/);
    await scan('779');
    await screen.findByText('Coca');
    server.cobro = paid;
    expect(await screen.findByText(/venta N.º 12 se guardó/, {}, nextPoll)).toBeInTheDocument();
    expect(screen.getByText('Coca')).toBeInTheDocument();

    document.body.innerHTML = '';
    sessionStorage.clear();
    server.cobro = pending;
    renderApp('/pos');
    fireEvent.click(await screen.findByRole('button', { name: 'Seguir vendiendo' }));
    expect(screen.queryByText(/Quedó un QR sin terminar/)).toBeNull();
  });

  it('cancelar vuelve al carrito con los productos', async () => {
    let answer = () => json({ message: 'El cliente está pagando.' }, 409);
    mockQr({ [`POST /pagos/qr/${pending.id}/cancelar`]: () => answer() });
    await showQr();
    await screen.findByRole('img', { name: 'Código QR para pagar' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar el QR' }));
    expect(await screen.findByText('El cliente está pagando.')).toBeInTheDocument();

    answer = () => json({ ...pending, status: 'CANCELADO' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar el QR' }));
    expect(await screen.findByRole('button', { name: 'Cobrar $ 1.350' })).toBeEnabled();
    expect(screen.getByText('Coca')).toBeInTheDocument();
  });

  it('si vence, genera otro con un identificador nuevo', async () => {
    const server = mockQr();
    server.cobro = { ...pending, status: 'VENCIDO', secondsLeft: 0 };
    await showQr();
    const retry = await screen.findByRole('button', { name: 'Generar otro QR' });
    server.cobro = pending;
    fireEvent.click(retry);
    await waitFor(() => expect(server.sent).toHaveLength(2));
    expect(server.sent[1]?.requestId).not.toBe(server.sent[0]?.requestId);
    expect(server.sent[1]?.items).toEqual(server.sent[0]?.items);
  });

  it('un pago para resolver avisa que no se cobre de nuevo', async () => {
    const server = mockQr();
    server.cobro = { ...pending, status: 'PARA_RESOLVER', error: 'La caja estaba cerrada.' };
    await showQr();
    expect(await screen.findByText(/No la cobres de nuevo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(screen.getByText('Escaneá el primer producto.')).toBeInTheDocument();
  });

  it('sin conexión deja volver al carrito, con una advertencia', async () => {
    mockQr({
      [`GET /pagos/qr/${pending.id}`]: () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await showQr();
    fireEvent.click(await screen.findByRole('button', { name: 'Volver al carrito' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Si el cliente llegó a pagar');
    expect(screen.getByRole('button', { name: 'Cobrar $ 1.350' })).toBeEnabled();
  });

  it('se puede registrar a mano, sin pedir el QR', async () => {
    const sent: CreateVentaInput[] = [];
    const server = mockQr({
      'POST /ventas': (init) => {
        sent.push(bodyOf(init));
        return json({ ...venta, qr: 'MANUAL' }, 201);
      },
    });
    renderApp('/pos');
    await scan('779');
    await screen.findByText('Coca');
    expect(screen.queryByLabelText(/Registrar a mano/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'QR' }));
    fireEvent.click(screen.getByLabelText(/Registrar a mano/));
    press('F9');
    expect(await screen.findByText('Venta N.º 12 cobrada')).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(server.sent).toHaveLength(0);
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

  const turno: TurnoSummary = {
    id: id(6),
    comercioName: 'Kiosco',
    sucursalName: 'Centro',
    cajaName: 'Caja 1',
    openedAt: '2026-12-18T12:00:00.000Z',
    openedByName: 'Ana',
    closedAt: null,
    closedByName: null,
    initialCashCents: 100000,
    expectedCashCents: 235000,
    countedCashCents: null,
    closingNote: null,
    salesCount: 1,
    voidedCount: 0,
    totals: [{ method: 'EFECTIVO', amountCents: 135000 }],
    incomeCents: 0,
    withdrawalCents: 0,
    movements: [],
    arqueos: [],
  };
  const closed: TurnoSummary = {
    ...turno,
    closedAt: '2026-12-18T20:00:00.000Z',
    closedByName: 'Ana',
    countedCashCents: 230000,
    arqueos: [
      {
        id: id(9),
        type: 'CIERRE',
        createdAt: '2026-12-18T20:00:00.000Z',
        userName: 'Ana',
        countedCashCents: 230000,
        expectedCashCents: 235000,
        bills: [{ value: 1000, count: 2 }],
      },
    ],
  };
  const retiro: CashMovement = {
    id: id(8),
    type: 'RETIRO',
    amountCents: 50000,
    reason: 'Pago a proveedor',
    createdAt: '2026-12-18T13:00:00.000Z',
    userName: 'Ana',
    voided: null,
  };
  const asCashier = () =>
    auth({ ...owner, isPinMode: true, user: { ...owner.user, role: 'CAJERO' } });
  /** Guarda el texto de cada ticket que se manda a imprimir. */
  const stubPrint = () => {
    const tickets: string[] = [];
    vi.stubGlobal('print', () => {
      tickets.push(document.querySelector('.ticket')?.textContent ?? '');
    });
    return tickets;
  };

  it('el cajero cuenta por billete a ciegas y al cerrar ve la diferencia', async () => {
    const tickets = stubPrint();
    const sent: unknown[] = [];
    let isOpen = true;
    mockApi({
      ...base,
      'POST /auth/refresh': asCashier,
      'GET /pos/estado': () => json(isOpen ? status : { ...status, turno: null }),
      'GET /turnos/actual': () => json({ ...turno, expectedCashCents: null, totals: [] }),
      'POST /turnos/cerrar': (init) => {
        sent.push(JSON.parse(String(init.body)));
        isOpen = false;
        return json(closed);
      },
    });
    renderApp('/pos');
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar caja' }));
    await screen.findByText(/Al cerrar vas a ver si falta o sobra/);
    expect(screen.queryByText(/esperado/)).toBeNull();

    // Sin cargar nada no se cierra en cero.
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar caja' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cargá lo que contaste');
    expect(sent).toEqual([]);

    type('Billetes de $ 1.000', '2');
    type('Monedas y chicos ($)', '300');
    expect(screen.getByText('$ 2.300,00')).toBeInTheDocument();
    type('Observación (opcional)', 'Faltó cambio');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar caja' }));
    expect(await screen.findByText('Faltan $ 50,00')).toBeInTheDocument();
    expect(sent).toEqual([
      {
        turnoId: id(6),
        countedCashCents: 230000,
        bills: [{ value: 1000, count: 2 }],
        note: 'Faltó cambio',
      },
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir cierre' }));
    await waitFor(() => expect(tickets).toHaveLength(1));
    expect(tickets[0]).toContain('CIERRE DE CAJA');
    expect(tickets[0]).toContain('2 x $ 1.000,00');
    expect(tickets[0]).toContain('Monedas y chicos$ 300,00');
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(await screen.findByText('Caja 1 está cerrada')).toBeInTheDocument();
  });

  it('guarda un arqueo con el total escrito, sin cerrar la caja', async () => {
    const sent: unknown[] = [];
    mockApi({
      ...base,
      'GET /turnos/actual': () => json(turno),
      'POST /turnos/arqueos': (init) => {
        sent.push(JSON.parse(String(init.body)));
        return json({ ...closed.arqueos[0], type: 'PARCIAL', bills: null }, 201);
      },
    });
    renderApp('/pos');
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar caja' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Escribir el total' }));
    type(/^Efectivo contado/, '2300');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar arqueo sin cerrar' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Arqueo guardado: $ 2.300,00. Faltan $ 50,00',
    );
    expect(sent).toEqual([{ turnoId: id(6), countedCashCents: 230000, bills: null }]);
    expect(screen.getByLabelText(/^Efectivo contado/)).toHaveValue('');
  });

  it('un retiro que se corta se reintenta con el mismo identificador', async () => {
    const tickets = stubPrint();
    const sent: { requestId: string }[] = [];
    mockApi({
      ...base,
      'GET /turnos/movimientos': () => json(sent.length > 1 ? [retiro] : []),
      'POST /turnos/movimientos': (init) => {
        sent.push(JSON.parse(String(init.body)) as { requestId: string });
        if (sent.length === 1) throw new TypeError('Failed to fetch');
        return json(retiro, 201);
      },
    });
    renderApp('/pos');
    fireEvent.click(await screen.findByRole('button', { name: 'Ingresos y retiros' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retiro' }));
    type('Importe', '500');
    fireEvent.click(screen.getByRole('button', { name: 'Pago a proveedor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Registrar retiro' }));
    await screen.findByText(/No sabemos si el retiro de \$ 500,00/);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/· Pago a proveedor/)).toBeInTheDocument();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]).toMatchObject({
      type: 'RETIRO',
      amountCents: 50000,
      reason: 'Pago a proveedor',
    });
    expect(screen.getByLabelText('Importe')).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir' }));
    await waitFor(() => expect(tickets[0]).toContain('RETIRO$ 500,00'));
  });

  it('el cajero registra ingresos, pero no retira ni anula', async () => {
    mockApi({
      ...base,
      'POST /auth/refresh': asCashier,
      'GET /turnos/movimientos': () => json([retiro]),
    });
    renderApp('/pos');
    fireEvent.click(await screen.findByRole('button', { name: 'Ingresos y retiros' }));
    await screen.findByText(/· Pago a proveedor/);
    expect(screen.getByRole('button', { name: 'Registrar ingreso' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retiro' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
  });

  it('el panel filtra los cierres y muestra e imprime el detalle', async () => {
    const tickets = stubPrint();
    const cierre = {
      id: id(6),
      sucursalName: 'Centro',
      cajaName: 'Caja 1',
      openedAt: turno.openedAt,
      closedAt: closed.closedAt,
      closedByName: 'Ana',
      expectedCashCents: 235000,
      countedCashCents: 230000,
      closingNote: null,
    };
    const detail: CierreDetail = { ...closed, movements: [retiro], voidedSales: [] };
    mockApi({
      ...base,
      'GET /cajas': () => json([]),
      'GET /cierres': () => json([]),
      'GET /cierres?from=2026-12-18': () => json([cierre]),
      [`GET /cierres/${id(6)}`]: () => json(detail),
      'GET /comercio': () =>
        json({ id: id(2), name: 'Kiosco', ticketWidthMm: 58, cashierDiscountPercent: 10 }),
    });
    renderApp('/admin/cierres');
    await screen.findByText('No hay cierres para mostrar.');
    type('Desde', '2026-12-18');
    const row = await screen.findByRole('row', { name: /Centro · Caja 1.*Faltan \$ 50,00/ });
    fireEvent.click(within(row).getByRole('link', { name: 'Centro · Caja 1' }));
    expect(await screen.findByText(/· Pago a proveedor/)).toBeInTheDocument();
    expect(screen.getByText('2 x $ 1.000,00 · Monedas y chicos $ 300,00')).toBeInTheDocument();
    const print = screen.getByRole('button', { name: 'Imprimir cierre' });
    await waitFor(() => expect(print).toBeEnabled());
    fireEvent.click(print);
    await waitFor(() => expect(tickets[0]).toContain('Retiro: Pago a proveedor-$ 500,00'));
  });

  it('una venta anulada con QR muestra cómo quedó la devolución', async () => {
    const voided = { at: venta.createdAt, userName: 'Ana', reason: 'Error' };
    const devolucion = { status: 'FALLIDA' as const, error: 'No hay dinero suficiente.' };
    mockApi({
      ...base,
      'GET /ventas': () => json([toSummary({ ...venta, qr: 'CONFIRMADO', voided, devolucion })]),
    });
    renderApp('/pos');
    fireEvent.click(await screen.findByRole('button', { name: 'Ventas del turno' }));
    expect(await screen.findByText(/No se pudo devolver el pago/)).toHaveTextContent(
      'No hay dinero suficiente.',
    );
  });

  it('una devolución en proceso se actualiza sola', async () => {
    const voided = { at: venta.createdAt, userName: 'Ana', reason: 'Error' };
    let refund: 'PENDIENTE' | 'HECHA' = 'PENDIENTE';
    mockApi({
      ...base,
      'GET /ventas': () =>
        json([toSummary({ ...venta, voided, devolucion: { status: refund, error: null } })]),
    });
    renderApp('/pos');
    fireEvent.click(await screen.findByRole('button', { name: 'Ventas del turno' }));
    await screen.findByText(/Se confirma sola/);
    refund = 'HECHA';
    expect(
      await screen.findByText(/El pago con QR se devolvió/, {}, { timeout: 4500 }),
    ).toBeInTheDocument();
  });

  it('el cajero no ve el botón de anular; el encargado sí', async () => {
    const summary = toSummary(venta);
    const open = async (role: SessionInfo['user']['role']) => {
      mockApi({
        ...base,
        'POST /auth/refresh': () =>
          auth({ ...owner, isPinMode: true, user: { ...owner.user, role } }),
        'GET /ventas': () => json([summary]),
      });
      renderApp('/pos');
      fireEvent.click(await screen.findByRole('button', { name: 'Ventas del turno' }));
      await screen.findByText(/Venta N.º 12/);
    };
    await open('CAJERO');
    expect(screen.queryByRole('button', { name: 'Anular' })).toBeNull();
    document.body.innerHTML = '';
    await open('ENCARGADO');
    expect(screen.getByRole('button', { name: 'Anular' })).toBeInTheDocument();
  });
});
