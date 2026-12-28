import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { ConexionMp, MpLocation, PagoParaResolver } from '@codelabs-pos/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { auth, id, json, mockApi, owner, renderApp, type Handler } from './test-utils';

const sucursal: ConexionMp['sucursales'][number] = {
  id: id(3),
  name: 'Centro',
  address: 'Calle 7 1000',
  location: null,
  isReady: false,
  cajas: [{ id: id(5), name: 'Caja 1', isReady: false }],
};
const connected: ConexionMp = {
  isAvailable: true,
  account: { mpUserId: '777', isTest: true, problem: null },
  sucursales: [sucursal],
};
const disconnected: ConexionMp = { ...connected, account: null };
const pago: PagoParaResolver = {
  id: id(4),
  kind: 'PAGO_SIN_VENTA',
  createdAt: '2026-12-28T12:00:00.000Z',
  amountCents: 135000,
  sucursalName: 'Centro',
  cajaName: 'Caja 1',
  userName: 'Ana',
  ventaNumber: null,
  items: [{ name: 'Coca', quantity: '2' }],
  error: 'La caja estaba cerrada.',
  refundStatus: null,
};
const base: Record<string, Handler> = {
  'POST /auth/refresh': () => auth(owner),
  'GET /pagos/para-resolver': () => json([]),
  'GET /pagos/mercado-pago': () => json(connected),
};
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body)) as unknown;
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe('Mercado Pago en el panel', () => {
  it('sin la aplicación configurada, no deja conectar', async () => {
    mockApi({
      ...base,
      'GET /pagos/mercado-pago': () => json({ ...disconnected, isAvailable: false }),
    });
    renderApp('/admin/mercado-pago');
    expect(await screen.findByRole('button', { name: 'Conectar Mercado Pago' })).toBeDisabled();
    expect(screen.queryByText('Sucursales', { selector: 'h3' })).toBeNull();
  });

  it('al volver de Mercado Pago manda el código una sola vez y muestra la cuenta', async () => {
    const sent: unknown[] = [];
    mockApi({
      ...base,
      'POST /pagos/mercado-pago/autorizar': (init) => {
        sent.push(bodyOf(init));
        return json(connected);
      },
    });
    const router = renderApp('/admin/mercado-pago/autorizar?code=TG-1&state=abc');
    expect(await screen.findByText('777')).toBeInTheDocument();
    expect(sent).toEqual([{ code: 'TG-1', state: 'abc' }]);
    expect(router.state.location.pathname).toBe('/admin/mercado-pago');
    expect(router.state.location.search).toBe('');
  });

  it('si el dueño no autorizó, lo dice y deja volver', async () => {
    mockApi(base);
    renderApp('/admin/mercado-pago/autorizar?error=access_denied');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se autorizó');
    expect(screen.getByRole('link', { name: 'Volver a Mercado Pago' })).toBeInTheDocument();
  });

  it('carga la dirección de la sucursal con la ubicación copiada de Google Maps', async () => {
    const sent: unknown[] = [];
    const location: MpLocation = {
      street: 'Calle 7',
      number: '1000',
      state: 'Buenos Aires',
      city: 'La Plata',
      latitude: -34.9187,
      longitude: -57.9553,
    };
    mockApi({
      ...base,
      'GET /pagos/mercado-pago/ciudades?provincia=Buenos%20Aires': () => json(['La Plata']),
      [`PUT /pagos/mercado-pago/sucursales/${sucursal.id}`]: (init) => {
        sent.push(bodyOf(init));
        return json({
          ...connected,
          sucursales: [
            {
              ...sucursal,
              location,
              isReady: true,
              cajas: [{ ...sucursal.cajas[0], isReady: true }],
            },
          ],
        });
      },
    });
    renderApp('/admin/mercado-pago');
    await screen.findByLabelText('Calle');
    type(/^Calle/, 'Calle 7');
    type(/^Altura/, '1000');
    type(/^Provincia/, 'Buenos Aires');
    type(/^Ciudad/, 'La Plata');
    type(/^Ubicación/, 'mi local');
    const submit = screen.getByRole('button', { name: 'Activar el QR en esta sucursal' });
    fireEvent.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('Google Maps');
    expect(sent).toHaveLength(0);

    type(/^Ubicación/, '-34.9187, -57.9553');
    fireEvent.click(submit);
    expect(await screen.findByText(/QR automático activo/)).toBeInTheDocument();
    expect(sent).toEqual([location]);
  });

  it('un pago sin venta se puede guardar, y devolverlo pide confirmación', async () => {
    const calls: string[] = [];
    mockApi({
      ...base,
      'GET /pagos/para-resolver': () => json([pago]),
      [`POST /pagos/para-resolver/${pago.id}/guardar-venta`]: () => {
        calls.push('guardar');
        return json({ message: 'Abrí primero la caja.' }, 409);
      },
      [`POST /pagos/para-resolver/${pago.id}/devolver`]: () => {
        calls.push('devolver');
        return json([]);
      },
    });
    renderApp('/admin/mercado-pago');
    expect(await screen.findByText('La caja estaba cerrada.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Hay pagos para resolver' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar la venta' }));
    expect(await screen.findByText('Abrí primero la caja.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Devolver el dinero' }));
    expect(calls).toEqual(['guardar']);
    fireEvent.click(screen.getByRole('button', { name: 'Sí, devolver' }));
    expect(await screen.findByText('No hay nada para resolver.')).toBeInTheDocument();
    expect(calls).toEqual(['guardar', 'devolver']);
  });

  it('el encargado resuelve pagos, pero no ve la cuenta', async () => {
    const sent: unknown[] = [];
    const fetchMock = mockApi({
      ...base,
      'POST /auth/refresh': () => auth({ ...owner, user: { ...owner.user, role: 'ENCARGADO' } }),
      'GET /pagos/para-resolver': () =>
        json([{ ...pago, kind: 'DEVOLUCION', ventaNumber: 12, refundStatus: 'FALLIDA' }]),
      [`POST /pagos/para-resolver/${pago.id}/resuelto`]: (init) => {
        sent.push(bodyOf(init));
        return json([]);
      },
    });
    renderApp('/admin/mercado-pago');
    expect(await screen.findByText(/Falta devolver la venta N.º 12/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar la venta' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reintentar la devolución' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ya lo resolví' }));
    type(/¿Qué hiciste/, 'Se lo di en efectivo');
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como resuelto' }));
    await waitFor(() => expect(sent).toEqual([{ reason: 'Se lo di en efectivo' }]));
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/pagos/mercado-pago')).toBe(false);
  });
});
