import type { SessionInfo } from '@codelabs-pos/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { routes } from './router';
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
    });
    const router = renderApp('/admin');

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@a.test' } });
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'Clave1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.');

    isValid = true;
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('heading', { name: 'Hoy en Kiosco' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin');
  });

  it('con PIN no se entra al panel', async () => {
    mockApi({ 'POST /auth/refresh': () => auth({ ...owner, isPinMode: true }) });
    const router = renderApp('/admin');
    expect(await screen.findByRole('button', { name: 'Ana, cambiar cajero' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/pos');
  });

  it('en la caja, "Ir al panel" aparece solo para quien puede usarlo', async () => {
    const open = async (session: SessionInfo) => {
      document.body.innerHTML = '';
      mockApi({ 'POST /auth/refresh': () => auth(session) });
      renderApp('/pos');
      await screen.findByRole('button', { name: `${session.user.name}, cambiar cajero` });
      return ['Ir al panel', 'Entrar con contraseña'].map(
        (name) => screen.queryByRole('link', { name }) !== null,
      );
    };
    expect(await open(owner)).toEqual([true, false]);
    expect(await open({ ...owner, isPinMode: true })).toEqual([false, true]);
    expect(await open({ ...owner, user: { ...owner.user, role: 'CAJERO' } })).toEqual([
      false,
      false,
    ]);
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

    fireEvent.click(await screen.findByRole('button', { name: 'Ana, cambiar cajero' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Carla' }));
    const type = (keys: string[]) => keys.forEach((key) => fireEvent.keyDown(window, { key }));
    type(['9', '9', '9', '9', 'Enter']);
    expect(await screen.findByRole('alert')).toHaveTextContent('PIN incorrecto.');
    type(['1', '2', '3', '4', 'Enter']);
    expect(
      await screen.findByRole('button', { name: 'Carla, cambiar cajero' }),
    ).toBeInTheDocument();
  });

  it('si una pantalla falla al dibujarse, avisa en español y deja volver a cargar', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Broken = () => {
      throw new Error('boom');
    };
    const withBroken = [
      { errorElement: routes[0]?.errorElement, children: [{ path: '/', element: <Broken /> }] },
    ];
    render(<RouterProvider router={createMemoryRouter(withBroken)} />);
    expect(screen.getByRole('heading', { name: 'Algo salió mal' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volver a cargar' })).toBeInTheDocument();
    vi.mocked(console.error).mockRestore();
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
