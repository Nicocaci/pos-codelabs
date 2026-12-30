import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  Comprobante,
  ComprobanteRow,
  Facturacion,
  PosProducto,
  PosStatus,
  ResumenComprobantes,
  Venta,
} from '@codelabs-pos/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { auth, id, json, mockApi, owner, renderApp, type Handler } from './test-utils';

const caja = { id: id(5), name: 'Caja 1' };
const status: PosStatus = {
  caja,
  cajas: [caja],
  turno: { id: id(6), openedAt: '2026-12-18T12:00:00.000Z', openedByName: 'Ana' },
  ticketWidthMm: 80,
  maxDiscountPercent: null,
  isInvoicing: true,
  isQrAutomatic: false,
};
const tv: PosProducto = { id: id(7), name: 'TV', priceCents: 135000, codes: ['779'], stock: '3' };
const pending: Comprobante = {
  id: id(4),
  kind: 'FACTURA',
  status: 'PENDIENTE',
  isTest: false,
  customer: null,
  authorization: null,
  isDelayed: false,
  error: null,
};
const issued: Comprobante = {
  ...pending,
  status: 'AUTORIZADO',
  authorization: {
    letter: 'B',
    salesPoint: 3,
    number: 125,
    issueDate: '2026-12-18',
    ivaCents: 23430,
    cae: '70417054367476',
    caeExpiresAt: '2026-12-28',
    issuer: {
      cuit: '20123456786',
      legalName: 'Ana Pérez',
      ivaCondition: 'RESPONSABLE_INSCRIPTO',
      grossIncome: '901-123456-7',
      activityStart: '2020-03-01',
      address: 'Corrientes 1234',
    },
    qrUrl: 'https://www.arca.gob.ar/fe/qr/?p=eyJ2ZXIiOjF9',
  },
};
const venta: Venta = {
  id: id(8),
  number: 12,
  createdAt: '2026-12-18T12:00:00.000Z',
  userName: 'Ana',
  totalCents: 135000,
  payments: [{ method: 'EFECTIVO', amountCents: 135000, receivedCents: 135000 }],
  qr: null,
  devolucion: null,
  voided: null,
  comercioName: 'Kiosco',
  sucursalName: 'Centro',
  sucursalAddress: 'Corrientes 1234',
  items: [
    { name: 'TV', quantity: '1', unitPriceCents: 135000, discountCents: 0, totalCents: 135000 },
  ],
  subtotalCents: 135000,
  discountCents: 0,
  changeCents: 0,
  factura: pending,
  notaCredito: null,
};
const resumen: ResumenComprobantes = {
  pendingCount: 0,
  oldestPendingAt: null,
  rejectedCount: 0,
  problem: null,
};

/** Texto del ticket en el momento de imprimir. */
let printed: string[] = [];
let hasQr = false;
/** Ancho de la hoja que se pidió al imprimir. */
let widths: string[] = [];
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  printed = [];
  hasQr = false;
  widths = [];
  vi.stubGlobal('print', () => {
    const ticket = document.querySelector('.ticket');
    const page = [...document.querySelectorAll('style')].at(-1)?.textContent ?? '';
    widths.push(/size: (\S+)/.exec(page)?.[1] ?? '');
    printed.push(ticket?.textContent ?? '');
    hasQr = Boolean(ticket?.querySelector('svg path')?.getAttribute('d'));
  });
});

describe('Factura al cobrar', () => {
  const base: Record<string, Handler> = {
    'POST /auth/refresh': () => auth(owner),
    'GET /pos/estado': () => json(status),
    'GET /productos/codigo/779': () => json(tv),
    [`GET /productos/carrito?ids=${tv.id}`]: () => json([tv]),
  };
  const scan = async () => {
    const input = await screen.findByLabelText('Buscar producto o escanear código');
    fireEvent.change(input, { target: { value: '779' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('TV');
  };
  const charge = () => fireEvent.keyDown(document.body, { key: 'F9' });

  it('espera el CAE y recién ahí imprime la factura completa', async () => {
    localStorage.setItem('pos-auto-print', '1');
    let polls = 0;
    mockApi({
      ...base,
      'POST /ventas': () => json(venta, 201),
      [`GET /ventas/${venta.id}`]: () =>
        json((polls += 1) === 1 ? venta : { ...venta, factura: issued }),
    });
    renderApp('/pos');
    await scan();
    charge();
    expect(await screen.findByText('Pidiendo la factura…')).toBeInTheDocument();
    expect(printed).toEqual([]);
    await waitFor(() => expect(printed).toHaveLength(1), { timeout: 4000 });
    for (const text of [
      'Factura B',
      'Código 006',
      '00003-00000125',
      'CUIT 20-12345678-6',
      'Inicio de actividades: 01/03/2020',
      'IVA Responsable Inscripto',
      'A CONSUMIDOR FINAL',
      'Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)',
      'IVA Contenido$ 234,30',
      'CAE N.º 70417054367476',
      'Vencimiento del CAE: 28/12/2026',
    ]) {
      expect(printed[0]).toContain(text);
    }
    expect(printed[0]).not.toContain('No válido como factura');
    expect(printed[0]).not.toContain('PRUEBA');
    expect(hasQr).toBe(true);
  });

  it('sigue esperando aunque la api haya programado un reintento', async () => {
    localStorage.setItem('pos-auto-print', '1');
    const delayed = { ...venta, factura: { ...pending, isDelayed: true } };
    let polls = 0;
    mockApi({
      ...base,
      'POST /ventas': () => json(delayed, 201),
      [`GET /ventas/${venta.id}`]: () =>
        json((polls += 1) < 3 ? delayed : { ...venta, factura: issued }),
    });
    renderApp('/pos');
    await scan();
    charge();
    expect(await screen.findByText('Pidiendo la factura…')).toBeInTheDocument();
    await waitFor(() => expect(printed).toHaveLength(1), { timeout: 4000 });
    expect(printed[0]).toContain('CAE N.º 70417054367476');
    expect(screen.getByText('00003-00000125')).toBeInTheDocument();
  });

  it('si el CAE no llega en 5 segundos, imprime en trámite; al reimprimir sale con CAE', async () => {
    localStorage.setItem('pos-auto-print', '1');
    let current = venta;
    mockApi({
      ...base,
      'POST /ventas': () => json(venta, 201),
      [`GET /ventas/${venta.id}`]: () => json(current),
    });
    renderApp('/pos');
    await scan();
    const start = Date.now();
    charge();
    await waitFor(() => expect(printed).toHaveLength(1), { timeout: 8000 });
    expect(Date.now() - start).toBeGreaterThanOrEqual(4900);
    expect(printed[0]).toContain('No válido como factura');
    expect(printed[0]).toContain('en trámite');
    expect(screen.getByText(/La factura quedó pendiente/)).toBeInTheDocument();

    current = { ...venta, factura: issued };
    fireEvent.click(screen.getByRole('button', { name: 'Imprimir ticket' }));
    await waitFor(() => expect(printed).toHaveLength(2));
    expect(printed[1]).toContain('CAE N.º 70417054367476');
    expect(hasQr).toBe(true);
  }, 12_000);

  it('la venta anulada imprime la nota de crédito, y la de prueba lo aclara', async () => {
    const notaCredito: Comprobante = { ...issued, kind: 'NOTA_CREDITO', isTest: true };
    const voided = { at: venta.createdAt, userName: 'Ana', reason: 'Error' };
    const sale = { ...venta, factura: issued, notaCredito, voided };
    mockApi({
      ...base,
      'GET /ventas': () => json([sale]),
      [`GET /ventas/${venta.id}`]: () => json(sale),
    });
    renderApp('/pos');
    fireEvent.click(await screen.findByRole('button', { name: 'Ventas del turno' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Imprimir' }));
    await waitFor(() => expect(printed).toHaveLength(1));
    expect(printed[0]).toContain('Nota de crédito B');
    expect(printed[0]).toContain('Código 008');
    expect(printed[0]).toContain('Anula: Factura B 00003-00000125');
    expect(printed[0]).toContain('SIN VALOR FISCAL');
  });

  it('desde $ 10.000.000 pide el documento antes de cobrar', async () => {
    const sent: unknown[] = [];
    const expensive = { ...tv, priceCents: 1_000_000_000 };
    mockApi({
      ...base,
      'GET /productos/codigo/779': () => json(expensive),
      [`GET /productos/carrito?ids=${tv.id}`]: () => json([expensive]),
      'POST /ventas': (init) => {
        sent.push((JSON.parse(String(init.body)) as { customer?: unknown }).customer);
        return json({ ...venta, factura: issued }, 201);
      },
    });
    renderApp('/pos');
    await scan();
    charge();
    expect(await screen.findByText('El DNI no es válido')).toBeInTheDocument();
    expect(sent).toEqual([]);
    fireEvent.change(screen.getByLabelText('Número del cliente'), {
      target: { value: '30.123.456' },
    });
    charge();
    await waitFor(() => expect(sent).toEqual([{ type: 'DNI', number: '30123456' }]));
  });
});

describe('Panel de facturación', () => {
  const datos = {
    cuit: '20123456786',
    legalName: 'Ana Pérez',
    ivaCondition: 'MONOTRIBUTO',
    grossIncome: 'Exento',
    activityStart: '2020-03-01',
    environment: 'HOMOLOGACION',
  } as const;
  const empty: Facturacion = {
    datos: null,
    certificate: null,
    hasPendingRequest: false,
    isEnabled: false,
  };
  const sucursal = {
    id: id(3),
    name: 'Centro',
    address: 'Corrientes 1234',
    salesPoint: 3,
    isActive: true,
  };
  const base: Record<string, Handler> = {
    'POST /auth/refresh': () => auth(owner),
    'GET /facturacion/resumen': () => json(resumen),
    'GET /sucursales': () => json([sucursal]),
  };
  const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('guía la configuración: datos, pedido, certificado, prueba y activación', async () => {
    let state = empty;
    const sent: Record<string, unknown> = {};
    const save =
      (name: string, next: Partial<Facturacion>): Handler =>
      (init) => {
        sent[name] = JSON.parse(String(init.body));
        state = { ...state, ...next };
        return json(state);
      };
    mockApi({
      ...base,
      'GET /facturacion': () => json(state),
      'PUT /facturacion/datos': save('datos', { datos }),
      'POST /facturacion/certificado/pedido': () => {
        state = { ...state, hasPendingRequest: true };
        return json({ fileName: 'pedido.csr', csr: 'PEDIDO-CSR' });
      },
      'POST /facturacion/certificado': save('certificado', {
        certificate: { expiresAt: '2028-12-18T12:00:00.000Z' },
        hasPendingRequest: false,
      }),
      'POST /facturacion/probar': () =>
        json([{ sucursalName: 'Centro', salesPoint: 3, lastNumber: 0 }]),
      'PUT /facturacion/estado': save('estado', { isEnabled: true }),
    });
    renderApp('/admin/facturacion/configuracion');
    await screen.findByText('1. Datos fiscales');
    expect(screen.queryByText('3. Certificado de ARCA')).toBeNull();
    change('CUIT', '20-12345678-6');
    change('Razón social', 'Ana Pérez');
    change('Condición frente al IVA', 'MONOTRIBUTO');
    fireEvent.change(screen.getByLabelText(/^Ingresos brutos/), { target: { value: 'Exento' } });
    change('Inicio de actividades', '2020-03-01');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Generar el pedido' }));
    expect(await screen.findByLabelText('Pedido de certificado')).toHaveValue('PEDIDO-CSR');
    expect(sent.datos).toEqual({ ...datos, cuit: '20-12345678-6' });
    const certificado = await screen.findByLabelText('Certificado de ARCA');
    fireEvent.change(certificado, { target: { value: 'CERT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cargar el certificado' }));
    expect(await screen.findByText(/Certificado cargado/)).toBeInTheDocument();
    expect(sent.certificado).toEqual({ certificate: 'CERT' });

    fireEvent.click(screen.getByRole('button', { name: 'Probar la conexión' }));
    expect(await screen.findByText('ARCA aceptó la conexión.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Activar la facturación' }));
    expect(await screen.findByText(/La facturación está activa/)).toBeInTheDocument();
    expect(sent.estado).toEqual({ isEnabled: true });
  });

  it('avisa antes de pasar a producción', async () => {
    mockApi({ ...base, 'GET /facturacion': () => json({ ...empty, datos }) });
    renderApp('/admin/facturacion/configuracion');
    await screen.findByText('1. Datos fiscales');
    change('Ambiente', 'PRODUCCION');
    expect(screen.getByRole('alert')).toHaveTextContent('Las facturas van a ser reales');
    expect(screen.getByRole('button', { name: 'Cambiar de ambiente' })).toBeInTheDocument();
  });

  it('muestra qué frena la emisión y permite corregir un rechazo', async () => {
    const rejected: ComprobanteRow = {
      id: id(9),
      kind: 'FACTURA',
      status: 'RECHAZADO',
      isTest: false,
      customer: { type: 'DNI', number: '99999999' },
      error: 'Documento inexistente (código 10015)',
      createdAt: venta.createdAt,
      sucursalName: 'Centro',
      ventaId: venta.id,
      ventaNumber: 12,
      totalCents: 1_000_000_000,
      number: null,
      cae: null,
    };
    const sent: unknown[] = [];
    mockApi({
      ...base,
      'GET /facturacion/resumen': () =>
        json({
          pendingCount: 2,
          oldestPendingAt: '2026-01-01T12:00:00.000Z',
          rejectedCount: 1,
          problem: { message: 'El certificado está vencido.', isBlocked: true },
        }),
      'GET /facturacion/comprobantes?filter=TODOS': () => json([rejected]),
      [`POST /facturacion/comprobantes/${rejected.id}/reintentar`]: (init) => {
        sent.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 204 });
      },
    });
    renderApp('/admin/facturacion');
    expect(await screen.findByText('El certificado está vencido.')).toBeInTheDocument();
    expect(screen.getByText(/2 comprobantes pendientes/)).not.toHaveTextContent('Se reintenta');
    expect(screen.getByText(/más de 3 días/)).toBeInTheDocument();
    expect(
      within(screen.getByRole('link', { name: /Facturación/ })).getByRole('img'),
    ).toBeInTheDocument();

    expect(await screen.findByText(/10015/)).toBeInTheDocument();
    change('Número del cliente', '30123456');
    fireEvent.click(screen.getByRole('button', { name: 'Volver a intentar' }));
    await waitFor(() => expect(sent).toEqual([{ customer: { type: 'DNI', number: '30123456' } }]));
  });

  it('reimprime desde Comprobantes el comprobante elegido, con el ancho del comercio', async () => {
    const notaCredito: Comprobante = { ...issued, id: id(2), kind: 'NOTA_CREDITO' };
    const voided = { at: venta.createdAt, userName: 'Ana', reason: 'Error' };
    const row = (kind: Comprobante['kind'], rowId: string): ComprobanteRow => ({
      id: rowId,
      kind,
      status: 'AUTORIZADO',
      isTest: false,
      customer: null,
      error: null,
      createdAt: venta.createdAt,
      sucursalName: 'Centro',
      ventaId: venta.id,
      ventaNumber: 12,
      totalCents: venta.totalCents,
      number: kind === 'FACTURA' ? 'B 00003-00000125' : 'B 00003-00000001',
      cae: '70417054367476',
    });
    mockApi({
      ...base,
      'GET /comercio': () =>
        json({ id: id(1), name: 'Kiosco', ticketWidthMm: 58, cashierDiscountPercent: 10 }),
      'GET /facturacion/comprobantes?filter=TODOS': () =>
        json([row('NOTA_CREDITO', notaCredito.id), row('FACTURA', issued.id)]),
      [`GET /ventas/${venta.id}/ticket`]: () =>
        json({ ...venta, factura: issued, notaCredito, voided }),
    });
    renderApp('/admin/facturacion');
    const buttons = await screen.findAllByRole('button', { name: 'Imprimir' });
    fireEvent.click(buttons[1] as HTMLElement);
    await waitFor(() => expect(printed).toHaveLength(1));
    expect(printed[0]).toContain('Factura B');
    expect(printed[0]).not.toContain('Nota de crédito');
    expect(widths).toEqual(['58mm']);
    fireEvent.click(buttons[0] as HTMLElement);
    await waitFor(() => expect(printed).toHaveLength(2));
    expect(printed[1]).toContain('Nota de crédito B');
  });

  it('el encargado ve los comprobantes pero no la configuración', async () => {
    const encargado = { ...owner, user: { ...owner.user, role: 'ENCARGADO' as const } };
    mockApi({
      ...base,
      'POST /auth/refresh': () => auth(encargado),
      'GET /facturacion/comprobantes?filter=TODOS': () => json([]),
    });
    const router = renderApp('/admin/facturacion/configuracion');
    expect(await screen.findByText('No hay comprobantes para mostrar.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/facturacion');
    expect(screen.queryByRole('link', { name: 'Configuración' })).toBeNull();
  });
});
