import { createBrowserRouter, Navigate } from 'react-router';
import { HealthPage } from './routes/HealthPage';

// Las rutas /pos (pantalla de venta) y /admin (panel del dueño) se agregan con sus módulos.
export const router = createBrowserRouter([
  { path: '/', element: <HealthPage /> },
  { path: '*', element: <Navigate to="/" replace /> },
]);
