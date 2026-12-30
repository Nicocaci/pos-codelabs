import { Outlet } from 'react-router';
import { useSession } from '../../auth/session';
import { BottomBar } from './BottomBar';
import { Avatar } from './MenuParts';
import { SideMenu } from './SideMenu';

/** En el celular no está el menú lateral: esto muestra en qué comercio y sucursal se está. */
function MobileHeader() {
  const { user, comercio, sucursal } = useSession();
  return (
    <header className="flex items-center justify-between gap-3 bg-menu px-5 py-3.5 md:hidden">
      <div className="min-w-0">
        <p className="truncate leading-tight font-bold">{comercio.name}</p>
        <p className="truncate text-sm text-bata-suave">{sucursal.name}</p>
      </div>
      <Avatar name={user.name} />
    </header>
  );
}

export function AdminLayout() {
  return (
    <div className="medidas-panel min-h-dvh text-cuerpo md:flex md:items-start">
      <MobileHeader />
      <SideMenu />
      <main className="mx-auto w-full max-w-contenido min-w-0 flex-1 px-5 pt-6 pb-28 md:pb-10 lg:px-9 lg:pt-7">
        <Outlet />
      </main>
      <BottomBar />
    </div>
  );
}
