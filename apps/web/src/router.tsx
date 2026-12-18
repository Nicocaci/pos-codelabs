import { createBrowserRouter, Navigate, type RouteObject } from 'react-router';
import { HomeRedirect, RequireAdmin, RequireSession } from './auth/guards';
import { AdminLayout } from './routes/admin/AdminLayout';
import { ComercioPage } from './routes/admin/ComercioPage';
import { EmpleadosPage } from './routes/admin/EmpleadosPage';
import { SucursalesPage } from './routes/admin/SucursalesPage';
import { HealthPage } from './routes/HealthPage';
import { LoginPage } from './routes/LoginPage';
import { PosPage } from './routes/PosPage';

export const routes: RouteObject[] = [
  { path: '/', element: <HomeRedirect /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/estado', element: <HealthPage /> },
  { element: <RequireSession />, children: [{ path: '/pos', element: <PosPage /> }] },
  {
    element: <RequireAdmin />,
    children: [
      {
        path: '/admin',
        element: <AdminLayout />,
        children: [
          { index: true, element: <Navigate to="/admin/empleados" replace /> },
          { path: 'empleados', element: <EmpleadosPage /> },
          { path: 'sucursales', element: <SucursalesPage /> },
          { path: 'comercio', element: <ComercioPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
];

export const createRouter = () => createBrowserRouter(routes);
