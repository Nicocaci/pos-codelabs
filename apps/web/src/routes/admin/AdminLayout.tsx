import { Link, NavLink, Outlet } from 'react-router';
import { useSession } from '../../auth/session';
import { LogoutButton } from '../../components/LogoutButton';

const tabStyles = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-12 items-center rounded-xl px-4 font-semibold ${isActive ? 'bg-reactivo text-tinta' : 'hover:bg-probeta'}`;

export function AdminLayout() {
  const session = useSession();
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-bata/70">{session.user.name}</p>
          <h1 className="text-2xl font-bold">{session.comercio.name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/pos"
            className="flex min-h-12 items-center rounded-xl bg-reactivo px-5 font-semibold text-tinta"
          >
            Ir a la caja
          </Link>
          <LogoutButton />
        </div>
      </header>
      <nav className="flex flex-wrap gap-2">
        <NavLink to="/admin/productos" className={tabStyles}>
          Productos
        </NavLink>
        <NavLink to="/admin/aumentos" className={tabStyles}>
          Aumentos
        </NavLink>
        <NavLink to="/admin/importar" className={tabStyles}>
          Importar
        </NavLink>
        <NavLink to="/admin/rubros" className={tabStyles}>
          Rubros
        </NavLink>
        <NavLink to="/admin/proveedores" className={tabStyles}>
          Proveedores
        </NavLink>
        <NavLink to="/admin/empleados" className={tabStyles}>
          Empleados
        </NavLink>
        <NavLink to="/admin/sucursales" className={tabStyles}>
          Sucursales
        </NavLink>
        <NavLink to="/admin/cierres" className={tabStyles}>
          Cierres
        </NavLink>
        <NavLink to="/admin/cajas" className={tabStyles}>
          Cajas
        </NavLink>
        {session.user.role === 'DUENO' && (
          <NavLink to="/admin/comercio" className={tabStyles}>
            Comercio
          </NavLink>
        )}
      </nav>
      <Outlet />
    </div>
  );
}
