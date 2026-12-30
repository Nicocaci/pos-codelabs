import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { useSession } from '../../auth/session';
import { Icon, Logo } from '../../components/icons';
import { LogoutButton } from '../../components/LogoutButton';
import { ROLE_NAMES } from '../../lib/roles';
import {
  INICIO,
  isCurrent,
  isGroup,
  menuFor,
  useNotices,
  type MenuGroup,
  type MenuLink,
  type Notice,
} from './menu';
import { Avatar, NoticeMark } from './MenuParts';

const STORAGE_KEY = 'panel-menu';
const TABLET_WIDTH = 1024;

/** Sin preferencia guardada, en una tablet arranca achicado: el contenido necesita el ancho. */
function readIsOpen(): boolean {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return saved === 'abierto';
  } catch {
    // El navegador puede tener bloqueado el almacenamiento: el menú funciona igual.
  }
  return window.innerWidth >= TABLET_WIDTH;
}

function saveIsOpen(isOpen: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, isOpen ? 'abierto' : 'achicado');
  } catch {
    // Igual que al leer: se pierde la preferencia y nada más.
  }
}

const rowStyles =
  'relative flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left -outline-offset-2 hover:bg-panel-alto';
const linkStyles = ({ isActive }: { isActive: boolean }) =>
  isActive ? 'bg-panel-alto font-bold text-reactivo' : 'font-medium text-bata-menu';

function LinkRow({
  link,
  notice,
  isOpen,
}: {
  link: MenuLink;
  notice: Notice | null | undefined;
  isOpen: boolean;
}) {
  return (
    <NavLink
      to={link.to}
      end={link.to === INICIO.to}
      title={isOpen ? undefined : link.label}
      className={(state) => `${rowStyles} ${isOpen ? '' : 'justify-center'} ${linkStyles(state)}`}
    >
      <Icon name={link.icon} />
      <span className={isOpen ? 'flex-1' : 'sr-only'}>{link.label}</span>
      {notice && (
        <NoticeMark
          notice={notice}
          isDot={!isOpen}
          className={isOpen ? '' : 'absolute top-2 right-2'}
        />
      )}
    </NavLink>
  );
}

/** En una ventana baja, lo recién desplegado puede quedar fuera de la lista. */
const showExpanded = (element: HTMLElement | null) =>
  element?.scrollIntoView?.({ block: 'nearest' });

function GroupRow({
  group,
  isOpen,
  isExpanded,
  hasCurrent,
  onToggle,
}: {
  group: MenuGroup;
  isOpen: boolean;
  isExpanded: boolean;
  hasCurrent: boolean;
  onToggle: () => void;
}) {
  // Achicado no se ve cuál de sus pantallas está abierta: se marca el grupo.
  const color =
    hasCurrent && !isOpen
      ? 'bg-panel-alto text-reactivo'
      : hasCurrent
        ? 'text-bata'
        : 'text-bata-menu';
  return (
    <div>
      <button
        type="button"
        aria-expanded={isExpanded}
        title={isOpen ? undefined : group.label}
        className={`${rowStyles} font-medium ${isOpen ? '' : 'justify-center'} ${color}`}
        onClick={onToggle}
      >
        <Icon name={group.icon} />
        <span className={isOpen ? 'flex-1' : 'sr-only'}>{group.label}</span>
        {isOpen && <Icon name={isExpanded ? 'plegar' : 'abrir'} className="size-4" />}
      </button>
      {isExpanded && (
        <div
          ref={showExpanded}
          className="mt-0.5 mb-1.5 ml-5.25 flex flex-col gap-0.5 border-l border-probeta pl-2.75"
        >
          {group.items.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              className={(state) =>
                `flex min-h-11 items-center rounded-lg px-3 -outline-offset-2 hover:bg-panel-alto ${linkStyles(state)}`
              }
            >
              {label}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

/** Mide el alto de la ventana y queda fijo: si no entra, se desplaza solo la lista del medio. */
export function SideMenu() {
  const { user, comercio, sucursal } = useSession();
  const { pathname } = useLocation();
  const notices = useNotices();
  const [isOpen, setIsOpen] = useState(readIsOpen);
  const entries = menuFor(user.role);
  const current =
    entries.filter(isGroup).find((group) => group.items.some(({ to }) => isCurrent(to, pathname)))
      ?.label ?? null;
  // Lo que se despliega a mano vale hasta entrar en una pantalla de otro grupo.
  const [choice, setChoice] = useState({ current, expanded: current });
  const expanded = choice.current === current ? choice.expanded : current;

  const changeIsOpen = (next: boolean) => {
    setIsOpen(next);
    saveIsOpen(next);
  };
  const toggleGroup = (label: string) => {
    setChoice({ current, expanded: isOpen && expanded === label ? null : label });
    if (!isOpen) changeIsOpen(true);
  };

  return (
    <aside
      aria-label="Menú"
      className={`sticky top-0 z-20 hidden h-dvh shrink-0 flex-col gap-4 border-r border-linea bg-menu px-3 py-4 text-cuerpo md:flex ${isOpen ? 'w-62' : 'w-18'}`}
    >
      <div className={`flex shrink-0 items-center gap-2.5 ${isOpen ? 'pl-1.5' : 'flex-col'}`}>
        <Logo />
        {isOpen && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-base leading-tight font-bold" title={comercio.name}>
              {comercio.name}
            </p>
            <p className="truncate text-xs text-bata-suave" title={sucursal.name}>
              {sucursal.name}
            </p>
          </div>
        )}
        <button
          type="button"
          aria-label={isOpen ? 'Achicar el menú' : 'Agrandar el menú'}
          title={isOpen ? 'Achicar el menú' : 'Agrandar el menú'}
          className="flex size-11 shrink-0 items-center justify-center rounded-control text-bata-suave hover:bg-panel-alto hover:text-bata"
          onClick={() => changeIsOpen(!isOpen)}
        >
          <Icon name="menu" />
        </button>
      </div>
      <Link
        to="/pos"
        title={isOpen ? undefined : 'Ir a la caja'}
        className="flex min-h-12 shrink-0 items-center justify-center gap-2.5 rounded-control bg-reactivo font-bold text-tinta hover:brightness-110"
      >
        <Icon name="caja" />
        <span className={isOpen ? '' : 'sr-only'}>Ir a la caja</span>
      </Link>
      <nav
        aria-label="Panel"
        className="sombra-al-pie -mx-3 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-3 scheme-dark [scrollbar-width:thin]"
      >
        {entries.map((entry) =>
          isGroup(entry) ? (
            <GroupRow
              key={entry.label}
              group={entry}
              isOpen={isOpen}
              isExpanded={isOpen && expanded === entry.label}
              hasCurrent={current === entry.label}
              onToggle={() => toggleGroup(entry.label)}
            />
          ) : (
            <LinkRow
              key={entry.to}
              link={entry}
              notice={entry.notice && notices[entry.notice]}
              isOpen={isOpen}
            />
          ),
        )}
      </nav>
      <div
        className={`relative flex shrink-0 items-center gap-2.5 border-t border-linea pt-3.5 ${isOpen ? 'flex-wrap pl-1.5' : 'flex-col'}`}
      >
        <span title={isOpen ? undefined : `${user.name}, ${ROLE_NAMES[user.role]}`}>
          <Avatar name={user.name} />
        </span>
        <div className={isOpen ? 'min-w-0 flex-1' : 'sr-only'}>
          <p className="truncate leading-tight font-semibold">{user.name}</p>
          <p className="text-xs text-bata-suave">{ROLE_NAMES[user.role]}</p>
        </div>
        <LogoutButton
          isIcon
          confirmClassName={
            isOpen
              ? 'grid w-full grid-cols-2 gap-2'
              : 'absolute bottom-0 left-full ml-5 grid w-60 grid-cols-2 gap-2 rounded-2xl bg-panel-alto p-3 shadow-xl'
          }
        />
      </div>
    </aside>
  );
}
