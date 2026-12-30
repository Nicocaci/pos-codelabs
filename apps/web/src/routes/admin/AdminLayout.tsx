import { Outlet } from 'react-router';
import { BottomBar } from './BottomBar';
import { SideMenu } from './SideMenu';

export function AdminLayout() {
  return (
    <div className="medidas-panel flex min-h-dvh items-start text-cuerpo">
      <SideMenu />
      <main className="mx-auto w-full max-w-contenido min-w-0 flex-1 px-5 pt-6 pb-28 md:pb-10 lg:px-9 lg:pt-7">
        <Outlet />
      </main>
      <BottomBar />
    </div>
  );
}
