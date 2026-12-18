import { useCallback, useState } from 'react';
import type { TurnoSummary, Venta } from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { canUseAdmin, useSession } from '../auth/session';
import { LogoutButton } from '../components/LogoutButton';
import { PinSwitch } from '../components/PinSwitch';
import { Button, ErrorText } from '../components/ui';
import { useHotkeys } from '../pos/hotkeys';
import { TicketPrinter } from '../pos/TicketPrinter';
import { AbrirCaja, CajaCerrada, CerrarCaja, ElegirCaja } from '../pos/Turno';
import { usePosStatus } from '../pos/usePosStatus';
import { VentasTurno } from '../pos/VentasTurno';
import { VentaScreen } from '../pos/VentaScreen';

type View = 'venta' | 'ventas' | 'cierre' | 'caja' | 'pin';

function Terminal() {
  const session = useSession();
  const { query, setStatus, refresh } = usePosStatus();
  const [view, setView] = useState<View>('venta');
  const [startsBrowsing, setStartsBrowsing] = useState(false);
  const [closed, setClosed] = useState<TurnoSummary | null>(null);
  const [toPrint, setToPrint] = useState<Venta | null>(null);
  const endPrint = useCallback(() => setToPrint(null), []);
  const openSale = (withProducts = false) => {
    setStartsBrowsing(withProducts);
    setView('venta');
  };
  const status = query.data;
  const isOpen = Boolean(status?.turno) && !closed;

  // En la pantalla de venta, F2 lo maneja el buscador.
  const canGoToSale = isOpen && (view === 'ventas' || view === 'cierre' || view === 'caja');
  useHotkeys(canGoToSale ? { F2: () => openSale(true) } : {});

  const renderView = () => {
    if (view === 'pin') return <PinSwitch onClose={() => setView('venta')} />;
    if (closed) return <CajaCerrada turno={closed} onDone={() => setClosed(null)} />;
    if (!status) return query.error ? <ErrorText error={query.error} /> : <p>Cargando…</p>;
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
      return <VentasTurno onPrint={setToPrint} onVoided={() => void refresh()} />;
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
        onPrint={setToPrint}
        onStatusChange={() => void refresh()}
      />
    );
  };

  return (
    <div className="mx-auto flex min-h-full max-w-7xl flex-col gap-4 p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-bata/70">
            {session.comercio.name} · {session.sucursal.name}
            {status?.caja && ` · ${status.caja.name}`}
          </p>
          <h1 className="text-xl font-bold">Atiende {session.user.name}</h1>
        </div>
        <nav className="flex flex-wrap items-center gap-2">
          {view !== 'venta' && !closed && (
            <Button onClick={() => openSale()}>Volver a vender</Button>
          )}
          {isOpen && view === 'venta' && (
            <>
              <Button variant="secondary" onClick={() => setView('ventas')}>
                Ventas
              </Button>
              <Button variant="secondary" onClick={() => setView('cierre')}>
                Cerrar caja
              </Button>
            </>
          )}
          {view === 'venta' &&
            !closed &&
            (session.canChangeSucursal || (status?.cajas.length ?? 0) > 1) && (
              <Button variant="secondary" onClick={() => setView('caja')}>
                Cambiar caja
              </Button>
            )}
          <Button variant="secondary" onClick={() => setView('pin')}>
            Cambiar cajero
          </Button>
          <Link
            to={canUseAdmin(session) ? '/admin' : '/login'}
            className="flex min-h-12 items-center rounded-xl px-3 underline"
          >
            Panel
          </Link>
          <LogoutButton />
        </nav>
      </header>
      <main>{renderView()}</main>
      {toPrint && (
        <TicketPrinter venta={toPrint} widthMm={status?.ticketWidthMm ?? 80} onDone={endPrint} />
      )}
    </div>
  );
}

export function PosPage() {
  const { user, sucursal } = useSession();
  // Otra persona u otra sucursal arranca con la pantalla limpia. El carrito se conserva.
  return <Terminal key={`${user.id}/${sucursal.id}`} />;
}
