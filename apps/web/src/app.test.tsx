import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SessionInfo } from '@codelabs-pos/shared';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { SessionProvider } from './auth/SessionProvider';
import { routes } from './router';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const owner: SessionInfo = {
  user: { id: id(1), name: 'Ana', role: 'DUENO' },
  comercio: { id: id(2), name: 'Kiosco' },
  sucursal: { id: id(3), name: 'Centro' },
  isPinMode: false,
  canChangeSucursal: false,
};
const carla = { id: id(4), name: 'Carla', role: 'CAJERO' } as const;

type Handler = (init: RequestInit) => Response;
const json = (body: unknown, status = 200) => Response.json(body, { status });
const auth = (session: SessionInfo, accessToken = 'token') => json({ accessToken, session });

/** Simula la api. Las claves son "MÉTODO /ruta". */
function mockApi(handlers: Record<string, Handler>) {
  const fetchMock = vi.fn((url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${url.replace('/api', '')}`;
    const handler = handlers[key];
    if (!handler) return Promise.reject(new Error(`Pedido sin simular: ${key}`));
    return Promise.resolve(handler(init));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </QueryClientProvider>,
  );
  return router;
}

const noSession: Handler = () => json({ message: 'Tu sesión venció.' }, 401);

describe('App', () => {
  it('sin sesión lleva al login, muestra el error y después entra al panel', async () => {
    let isValid = false;
    mockApi({
      'POST /auth/refresh': noSession,
      'POST /auth/login': () =>
        isValid ? auth(owner) : json({ message: 'Email o contraseña incorrectos.' }, 401),
      'GET /usuarios': () => json([]),
    });
    const router = renderApp('/admin');

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@a.test' } });
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'Clave1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.');

    isValid = true;
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('heading', { name: 'Empleados' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/empleados');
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
    renderApp('/admin');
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
    const router = renderApp('/admin');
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
