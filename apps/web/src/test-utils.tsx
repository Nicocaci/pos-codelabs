import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { SessionInfo } from '@codelabs-pos/shared';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { vi } from 'vitest';
import { SessionProvider } from './auth/SessionProvider';
import { routes } from './router';

export const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

export const owner: SessionInfo = {
  user: { id: id(1), name: 'Ana', role: 'DUENO' },
  comercio: { id: id(2), name: 'Kiosco' },
  sucursal: { id: id(3), name: 'Centro' },
  isPinMode: false,
  canChangeSucursal: false,
};

export type Handler = (init: RequestInit) => Response;
export const json = (body: unknown, status = 200) => Response.json(body, { status });
export const auth = (session: SessionInfo, accessToken = 'token') => json({ accessToken, session });

/** Simula la api. Las claves son "MÉTODO /ruta". */
export function mockApi(handlers: Record<string, Handler>) {
  const fetchMock = vi.fn((url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${url.replace('/api', '')}`;
    const handler = handlers[key];
    if (!handler) return Promise.reject(new Error(`Pedido sin simular: ${key}`));
    return Promise.resolve(handler(init));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export function renderApp(path: string) {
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
