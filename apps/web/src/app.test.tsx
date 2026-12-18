import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { auth, id, json, mockApi, owner, renderApp, type Handler } from './test-utils';

const carla = { id: id(4), name: 'Carla', role: 'CAJERO' } as const;
const noSession: Handler = () => json({ message: 'Tu sesión venció.' }, 401);

describe('App', () => {
  it('sin sesión lleva al login, muestra el error y después entra al panel', async () => {
    let isValid = false;
    mockApi({
      'POST /auth/refresh': noSession,
      'POST /auth/login': () =>
        isValid ? auth(owner) : json({ message: 'Email o contraseña incorrectos.' }, 401),
      'GET /productos?estado=activos&page=1': () => json({ items: [], total: 0, pageSize: 50 }),
      'GET /rubros': () => json([]),
      'GET /proveedores': () => json([]),
    });
    const router = renderApp('/admin');

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@a.test' } });
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'Clave1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.');

    isValid = true;
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('heading', { name: 'Productos' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/productos');
  });

  it('con PIN no se entra al panel', async () => {
    mockApi({ 'POST /auth/refresh': () => auth({ ...owner, isPinMode: true }) });
    const router = renderApp('/admin');
    expect(await screen.findByText('Atiende Ana')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/pos');
  });

  it('cambia de cajero con el teclado y avisa si el PIN está mal', async () => {
    mockApi({
      'POST /auth/refresh': () => auth(owner),
      'GET /auth/pin': () => json([carla]),
      'POST /auth/pin': ({ body }) =>
        String(body).includes('"pin":"1234"')
          ? json({ ...owner, user: carla, isPinMode: true })
          : json({ message: 'PIN incorrecto.' }, 400),
    });
    renderApp('/pos');

    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar cajero' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Carla' }));
    const type = (keys: string[]) => keys.forEach((key) => fireEvent.keyDown(window, { key }));
    type(['9', '9', '9', '9', 'Enter']);
    expect(await screen.findByRole('alert')).toHaveTextContent('PIN incorrecto.');
    type(['1', '2', '3', '4', 'Enter']);
    expect(await screen.findByText('Atiende Carla')).toBeInTheDocument();
  });

  it('renueva el token vencido una sola vez y repite el pedido', async () => {
    let refreshes = 0;
    const fetchMock = mockApi({
      'POST /auth/refresh': () => auth(owner, `token-${++refreshes}`),
      'GET /usuarios': ({ headers }) =>
        new Headers(headers).get('Authorization') === 'Bearer token-2'
          ? json([
              {
                ...carla,
                email: null,
                sucursalId: null,
                isActive: true,
                hasPassword: false,
                hasPin: true,
              },
            ])
          : noSession({}),
    });
    renderApp('/admin/empleados');
    expect(await screen.findByText('Carla')).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/auth/refresh')).toHaveLength(2);
  });

  it('si la sesión se pierde, vuelve al login', async () => {
    let isFirst = true;
    mockApi({
      'POST /auth/refresh': () => {
        if (!isFirst) return noSession({});
        isFirst = false;
        return auth(owner);
      },
      'GET /usuarios': noSession,
    });
    const router = renderApp('/admin/empleados');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });

  it('sin conexión ofrece reintentar en lugar de pedir la contraseña', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    renderApp('/pos');
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });
});
