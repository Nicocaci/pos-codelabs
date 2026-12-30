import { createBrowserRouter, Navigate, type RouteObject } from 'react-router';
import { HomeRedirect, RequireAdmin, RequireSession } from './auth/guards';
import { AdminLayout } from './routes/admin/AdminLayout';
import { AumentosPage } from './routes/admin/AumentosPage';
import { CajasPage } from './routes/admin/CajasPage';
import { CierrePage } from './routes/admin/CierrePage';
import { CierresPage } from './routes/admin/CierresPage';
import { ProveedoresPage, RubrosPage } from './routes/admin/ClasificacionPage';
import { ComercioPage } from './routes/admin/ComercioPage';
import { EmpleadosPage } from './routes/admin/EmpleadosPage';
import { FacturacionPage } from './routes/admin/FacturacionPage';
import { FacturasPage } from './routes/admin/FacturasPage';
import { ImportarPage } from './routes/admin/ImportarPage';
import { InicioPage } from './routes/admin/InicioPage';
import { AutorizarMercadoPagoPage, MercadoPagoPage } from './routes/admin/MercadoPagoPage';
import { ProductoPage } from './routes/admin/ProductoPage';
import { ProductosPage } from './routes/admin/ProductosPage';
import { ReportesPage } from './routes/admin/ReportesPage';
import { SucursalesPage } from './routes/admin/SucursalesPage';
import { ErrorPage } from './routes/ErrorPage';
import { HealthPage } from './routes/HealthPage';
import { LoginPage } from './routes/LoginPage';
import { PosPage } from './routes/PosPage';

const pages: RouteObject[] = [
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
          { index: true, element: <InicioPage /> },
          { path: 'productos', element: <ProductosPage /> },
          { path: 'productos/:id', element: <ProductoPage /> },
          { path: 'aumentos', element: <AumentosPage /> },
          { path: 'importar', element: <ImportarPage /> },
          { path: 'rubros', element: <RubrosPage /> },
          { path: 'proveedores', element: <ProveedoresPage /> },
          { path: 'empleados', element: <EmpleadosPage /> },
          { path: 'reportes', element: <ReportesPage /> },
          { path: 'cierres', element: <CierresPage /> },
          { path: 'cierres/:id', element: <CierrePage /> },
          { path: 'facturacion', element: <FacturasPage /> },
          { path: 'facturacion/configuracion', element: <FacturacionPage /> },
          { path: 'mercado-pago', element: <MercadoPagoPage /> },
          { path: 'mercado-pago/autorizar', element: <AutorizarMercadoPagoPage /> },
          { path: 'cajas', element: <CajasPage /> },
          { path: 'sucursales', element: <SucursalesPage /> },
          { path: 'comercio', element: <ComercioPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
];

export const routes: RouteObject[] = [{ errorElement: <ErrorPage />, children: pages }];

export const createRouter = () => createBrowserRouter(routes);
