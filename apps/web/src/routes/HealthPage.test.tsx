import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HealthPage } from './HealthPage';

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <HealthPage />
    </QueryClientProvider>,
  );
}

function mockFetch(status: number, body: unknown) {
  const fetchMock = vi.fn(() => Promise.resolve(Response.json(body, { status })));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('HealthPage', () => {
  it('muestra la api y la base funcionando', async () => {
    const fetchMock = mockFetch(200, {
      status: 'ok',
      database: 'up',
      timestamp: '2026-12-17T15:00:00.000Z',
    });

    renderPage();

    expect(await screen.findByText('Funcionando')).toBeInTheDocument();
    expect(screen.getByText('Conectada')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/health', expect.anything());
  });

  it('muestra la base caída cuando la api responde 503', async () => {
    mockFetch(503, { status: 'error', database: 'down', timestamp: '2026-12-17T15:00:00.000Z' });

    renderPage();

    expect(await screen.findByText('Con problemas')).toBeInTheDocument();
    expect(screen.getByText('Sin conexión')).toBeInTheDocument();
  });

  it('avisa si no se puede conectar con la api', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );

    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con la API.');
  });
});
