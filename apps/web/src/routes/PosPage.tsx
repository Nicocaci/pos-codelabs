import { useCallback, useState, type ReactNode } from 'react';
import type { PosStatus, TurnoSummary, Venta } from '@codelabs-pos/shared';
import { canUseAdmin, useSession } from '../auth/session';
import { Icon, Logo } from '../components/icons';
import { LogoutButton } from '../components/LogoutButton';
import { PinSwitch } from '../components/PinSwitch';
import { Pending } from '../components/States';
import { Button, LinkButton } from '../components/ui';
import { relativeMoment } from '../lib/dates';
import { useHotkeys } from '../pos/hotkeys';
import { Movimientos } from '../pos/Movimientos';
import { TicketCierre, TicketMovimiento } from '../pos/TicketCaja';
import { Ticket, TicketPrinter } from '../pos/TicketPrinter';
import { AbrirCaja, CajaCerrada, CerrarCaja, ElegirCaja } from '../pos/Turno';
import { usePosStatus } from '../pos/usePosStatus';
import { VentasTurno } from '../pos/VentasTurno';
import { VentaScreen } from '../pos/VentaScreen';

type View = 'venta' | 'ventas' | 'movimientos' | 'cierre' | 'caja' | 'pin';

/** "abierta desde las 08:02", "abierta desde ayer a las 22:10" o "cerrada". */
const turnoText = (turno: PosStatus['turno']) =>
  turno ? `abierta desde ${relativeMoment(turno.openedAt).replace(/^hoy a /, '')}` : 'cerrada';

function Terminal() {
  const session = useSession();
  const { query, setStatus, refresh } = usePosStatus();
  const [view, setView] = useState<View>('venta');
  const [startsBrowsing, setStartsBrowsing] = useState(false);
  const [closed, setClosed] = useState<TurnoSummary | null>(null);
  const [toPrint, setToPrint] = useState<ReactNode>(null);
  const endPrint = useCallback(() => setToPrint(null), []);
  const printVenta = (venta: Venta) => setToPrint(<Ticket venta={venta} />);
  // En el celular las acciones están plegadas: así la venta empieza arriba de todo.
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const goTo = (next: View) => {
    setIsMenuOpen(false);
    setView(next);
  };
  const openSale = (withProducts = false) => {
    setStartsBrowsing(withProducts);
    goTo('venta');
  };
  const status = query.data;
  const isOpen = Boolean(status?.turno) && !closed;

  // En la pantalla de venta, F2 lo maneja el buscador.
  const canGoToSale = isOpen && view !== 'venta' && view !== 'pin';
  useHotkeys(canGoToSale ? { F2: () => openSale(true) } : {});

  const renderView = () => {
    if (view === 'pin') return <PinSwitch onClose={() => setView('venta')} />;
    if (closed) {
      return (
        <CajaCerrada
          turno={closed}
          onPrint={() => setToPrint(<TicketCierre turno={closed} />)}
          onDone={() => setClosed(null)}
        />
      );
    }
    if (!status) return <Pending error={query.error} />;
    if (view === 'caja' || !status.caja) {
      return (
        <ElegirCaja
          status={status}
          onChosen={(next) => {
            setStatus(next);
            setView('venta');
            void refresh();
          }}
        />
      );
    }
    if (!status.turno) return <AbrirCaja cajaName={status.caja.name} onOpened={setStatus} />;
    if (view === 'ventas') {
      return <VentasTurno onPrint={printVenta} onVoided={() => void refresh()} />;
    }
    if (view === 'movimientos') {
      const { name } = status.caja;
      return (
        <Movimientos
          onPrint={(movement) =>
            setToPrint(<TicketMovimiento movement={movement} cajaName={name} />)
          }
          onChange={() => void refresh()}
        />
      );
    }
    if (view === 'cierre') {
      return (
        <CerrarCaja
          onClosed={(turno) => {
            setClosed(turno);
            setView('venta');
            void refresh();
          }}
        />
      );
    }
    return (
      <VentaScreen
        startsBrowsing={startsBrowsing}
        status={status}
        onPrint={printVenta}
        onStatusChange={() => void refresh()}
      />
    );
  };

  const isSelling = view === 'venta' && isOpen;
  const canChangeCaja = session.canChangeSucursal || (status?.cajas.length ?? 0) > 1;

  return (
    // Desde tablet, la caja ocupa justo la ventana y se desplaza cada parte por su lado.
    <div className="flex min-h-dvh flex-col md:h-dvh">
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b md:justify-between md:gap-x-5 border-linea bg-menu px-4 py-2.5 lg:px-6">
        <div className="flex min-w-0 items-center gap-3.5 max-md:flex-1">
          <Logo className="size-7.5" />
          <div className="min-w-0">
            <h1 className="text-lg leading-tight font-bold">{status?.caja?.name ?? 'Caja'}</h1>
            <p className="text-sm text-bata-suave">
              {session.sucursal.name}
              {status?.caja && `, ${turnoText(isOpen ? status.turno : null)}`}
            </p>
          </div>
        </div>
        {view !== 'venta' && !closed && (
          <Button
            variant="secondary"
            className="text-cuerpo max-md:px-3! md:ml-auto"
            onClick={() => openSale()}
          >
            Volver a vender
          </Button>
        )}
        <Button
          variant="secondary"
          className="px-3! md:hidden"
          aria-label="Opciones de la caja"
          aria-expanded={isMenuOpen}
          aria-controls="opciones-caja"
          onClick={() => setIsMenuOpen(!isMenuOpen)}
        >
          <Icon name="mas" className="size-6" />
        </Button>
        <nav
          id="opciones-caja"
          aria-label="Caja"
          className={`flex items-center gap-1 text-cuerpo max-md:w-full max-md:flex-col max-md:items-stretch max-md:py-2 md:flex-wrap ${isMenuOpen ? '' : 'max-md:hidden'}`}
        >
          {isSelling && (
            <>
              <Button variant="ghost" className="px-3!" onClick={() => goTo('ventas')}>
                Ventas del turno
              </Button>
              <Button variant="ghost" className="px-3!" onClick={() => goTo('movimientos')}>
                Ingresos y retiros
              </Button>
              <Button variant="ghost" className="px-3!" onClick={() => goTo('cierre')}>
                Cerrar caja
              </Button>
            </>
          )}
          {view === 'venta' && !closed && canChangeCaja && (
            <Button variant="ghost" className="px-3!" onClick={() => goTo('caja')}>
              Cambiar caja
            </Button>
          )}
          {canUseAdmin(session) && (
            <LinkButton variant="ghost" className="px-3!" to="/admin">
              Ir al panel
            </LinkButton>
          )}
          {session.isPinMode && (
            <LinkButton variant="ghost" className="px-3!" to="/login">
              Entrar con contraseña
            </LinkButton>
          )}
          <button
            type="button"
            className="min-h-12 rounded-control bg-probeta px-4 font-semibold hover:brightness-110"
            onClick={() => goTo('pin')}
          >
            {session.user.name}, cambiar cajero
          </button>
          <LogoutButton variant="ghost" />
        </nav>
      </header>
      {isSelling ? (
        <main className="flex min-h-0 flex-1 flex-col">{renderView()}</main>
      ) : (
        <main className="min-h-0 flex-1 md:overflow-y-auto">
          <div className="mx-auto max-w-7xl p-4 lg:p-6">{renderView()}</div>
        </main>
      )}
      {toPrint && (
        <TicketPrinter widthMm={status?.ticketWidthMm ?? 80} onDone={endPrint}>
          {toPrint}
        </TicketPrinter>
      )}
    </div>
  );
}

export function PosPage() {
  const { user, sucursal } = useSession();
  // Otra persona u otra sucursal arranca con la pantalla limpia. El carrito se conserva.
  return <Terminal key={`${user.id}/${sucursal.id}`} />;
}
