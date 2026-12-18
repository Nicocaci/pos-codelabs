import { MEDIO_PAGO_NAMES, type CashMovement, type TurnoSummary } from '@codelabs-pos/shared';
import { useSession } from '../auth/session';
import { formatDate } from '../lib/forms';
import { TicketRow } from './TicketPrinter';
import { countLines, differenceText } from './turno-text';

const Rule = () => <hr className="my-2 border-t border-dashed border-black" />;

function Signature() {
  return <p className="mt-8 border-t border-black pt-1 text-center">Firma y aclaración</p>;
}

export function TicketMovimiento({
  movement,
  cajaName,
}: {
  movement: CashMovement;
  cajaName: string;
}) {
  const { comercio, sucursal } = useSession();
  return (
    <>
      <header className="text-center">
        <p className="text-[1.3em] font-bold">{comercio.name}</p>
        <p>
          {sucursal.name} · {cajaName}
        </p>
      </header>
      <p className="mt-2">{formatDate(movement.createdAt)}</p>
      <p>Registró: {movement.userName}</p>
      {movement.voided && <p className="text-center text-[1.3em] font-bold">ANULADO</p>}
      <Rule />
      <TicketRow
        label={movement.type === 'RETIRO' ? 'RETIRO' : 'INGRESO'}
        cents={movement.amountCents}
        strong
      />
      <p>Motivo: {movement.reason}</p>
      <Signature />
    </>
  );
}

export function TicketCierre({ turno }: { turno: TurnoSummary }) {
  const lines = turno.arqueos.filter(({ type }) => type === 'CIERRE').flatMap(countLines);
  return (
    <>
      <header className="text-center">
        <p className="text-[1.3em] font-bold">{turno.comercioName}</p>
        <p>
          {turno.sucursalName} · {turno.cajaName}
        </p>
        <p className="font-bold">CIERRE DE CAJA</p>
      </header>
      <p className="mt-2">
        Abrió: {turno.openedByName}, {formatDate(turno.openedAt)}
      </p>
      {turno.closedAt && (
        <p>
          Cerró: {turno.closedByName}, {formatDate(turno.closedAt)}
        </p>
      )}
      <Rule />
      <p>
        Ventas: {turno.salesCount} · Anuladas: {turno.voidedCount}
      </p>
      {turno.totals.map(({ method, amountCents }) => (
        <TicketRow key={method} label={MEDIO_PAGO_NAMES[method]} cents={amountCents} />
      ))}
      <Rule />
      <TicketRow label="Efectivo inicial" cents={turno.initialCashCents} />
      {turno.movements
        .filter(({ voided }) => !voided)
        .map(({ id, type, reason, amountCents }) => (
          <TicketRow
            key={id}
            label={`${type === 'RETIRO' ? 'Retiro' : 'Ingreso'}: ${reason}`}
            cents={type === 'RETIRO' ? -amountCents : amountCents}
          />
        ))}
      {turno.expectedCashCents !== null && (
        <TicketRow label="Esperado" cents={turno.expectedCashCents} />
      )}
      {lines.length > 0 && (
        <>
          <Rule />
          {lines.map(({ label, cents }) => (
            <TicketRow key={label} label={label} cents={cents} />
          ))}
        </>
      )}
      {turno.countedCashCents !== null && turno.expectedCashCents !== null && (
        <>
          <Rule />
          <TicketRow label="CONTADO" cents={turno.countedCashCents} strong />
          <p className="font-bold">
            {differenceText(turno.countedCashCents, turno.expectedCashCents)}
          </p>
        </>
      )}
      {turno.closingNote && <p className="mt-2">Observación: {turno.closingNote}</p>}
      <Signature />
    </>
  );
}
