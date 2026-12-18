import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import './index.css';
import { SessionProvider } from './auth/SessionProvider';
import { createRouter } from './router';

const queryClient = new QueryClient({
  defaultOptions: {
    // Sin conexión, por defecto los pedidos quedan en pausa y un cobro esperaría sin avisar.
    queries: { networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
});
const router = createRouter();

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('No se encontró el elemento #root');

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </QueryClientProvider>
  </StrictMode>,
);
