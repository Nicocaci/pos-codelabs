import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { useSession } from '../../auth/session';
import { Icon } from '../../components/icons';
import { LogoutButton } from '../../components/LogoutButton';
import { LinkButton } from '../../components/ui';
import { ROLE_NAMES } from '../../lib/roles';
import { INICIO, isCurrent, isGroup, menuFor, REPORTES, useNotices, type MenuLink } from './menu';
import { Avatar, NoticeMark } from './MenuParts';

const TABS: MenuLink[] = [
  INICIO,
  REPORTES,
  { to: '/admin/productos', label: 'Productos', icon: 'catalogo' },
];
const isTab = (to: string) => TABS.some((tab) => tab.to === to);

const tabStyles = (isActive: boolean) =>
  `relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-control text-xs font-semibold -outline-offset-2 ${isActive ? 'text-reactivo' : 'text-bata-suave'}`;
const rowStyles = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-12 items-center gap-3 rounded-control px-3 ${isActive ? 'bg-panel-alto font-bold text-reactivo' : 'font-medium text-bata-menu'}`;

/** En pantallas angostas reemplaza al menú lateral. "Más" abre lo que no entra en la barra. */
export function BottomBar() {
  const { user, comercio, sucursal } = useSession();
  const { pathname } = useLocation();
  const notices = useNotices();
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const close = () => setIsMoreOpen(false);

  useEffect(() => {
    if (!isMoreOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMoreOpen(false);
    };
    // Con "Más" abierto se desplaza su lista y no la pantalla de atrás.
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMoreOpen]);

  const hasNotice = Boolean(notices.facturacion ?? notices.mercadoPago);
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 md:hidden">
      {isMoreOpen && (
        <div
          id="mas-opciones"
          className="flex h-dvh flex-col gap-4 overflow-y-auto overscroll-contain bg-menu p-5 pb-28"
        >
          <div className="flex flex-wrap items-center gap-3">
            <Avatar name={user.name} />
            <div className="min-w-0 flex-1">
              <p className="truncate leading-tight font-semibold">{user.name}</p>
              <p className="truncate text-sm text-bata-suave">
                {ROLE_NAMES[user.role]} · {comercio.name} · {sucursal.name}
              </p>
            </div>
            <LogoutButton isIcon confirmClassName="grid w-full grid-cols-2 gap-2" />
          </div>
          <LinkButton to="/pos">
            <Icon name="caja" />
            Ir a la caja
          </LinkButton>
          <nav aria-label="Más opciones" className="flex flex-col gap-0.5">
            {menuFor(user.role).map((entry) => {
              if (!isGroup(entry)) {
                if (isTab(entry.to)) return null;
                const mark = entry.notice && notices[entry.notice];
                return (
                  <NavLink key={entry.to} to={entry.to} className={rowStyles} onClick={close}>
                    <Icon name={entry.icon} />
                    <span className="flex-1">{entry.label}</span>
                    {mark && <NoticeMark notice={mark} />}
                  </NavLink>
                );
              }
              return (
                <div key={entry.label} className="py-2">
                  <p className="flex items-center gap-3 px-3 py-1 text-sm text-bata-suave">
                    <Icon name={entry.icon} />
                    {entry.label}
                  </p>
                  {entry.items
                    .filter(({ to }) => !isTab(to))
                    .map(({ to, label }) => (
                      <NavLink key={to} to={to} className={rowStyles} onClick={close}>
                        <span className="pl-8">{label}</span>
                      </NavLink>
                    ))}
                </div>
              );
            })}
          </nav>
        </div>
      )}
      <nav
        aria-label="Accesos"
        className="absolute inset-x-0 bottom-0 grid auto-cols-fr grid-flow-col border-t border-linea bg-menu px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        {TABS.map(({ to, label, icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === INICIO.to}
            className={({ isActive }) => tabStyles(isActive && !isMoreOpen)}
            onClick={close}
          >
            <Icon name={icon} className="size-6" />
            {label}
          </NavLink>
        ))}
        <button
          type="button"
          aria-expanded={isMoreOpen}
          aria-controls="mas-opciones"
          className={tabStyles(isMoreOpen || !TABS.some(({ to }) => isCurrent(to, pathname)))}
          onClick={() => setIsMoreOpen(!isMoreOpen)}
        >
          <Icon name="mas" className="size-6" />
          Más
          {hasNotice && (
            <NoticeMark
              notice={{ label: 'Hay algo para revisar', count: null }}
              className="absolute top-1.5 left-1/2 ml-3"
            />
          )}
        </button>
      </nav>
    </div>
  );
}
