import { formatARS, MEDIO_PAGO_NAMES, type TurnoSummary } from '@codelabs-pos/shared';
import { formatDate } from '../lib/forms';
import { differenceText } from './turno-text';

export function Difference({ counted, expected }: { counted: number; expected: number }) {
  return (
    <span
      className={`font-bold whitespace-nowrap ${counted === expected ? 'text-reactivo' : 'text-alerta'}`}
    >
      {differenceText(counted, expected)}
    </span>
  );
}

function Line({ label, cents, strong }: { label: string; cents: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-2 ${strong ? 'text-lg font-bold' : ''}`}>
      <dt>{label}</dt>
      <dd className="font-mono whitespace-nowrap">{formatARS(cents)}</dd>
    </div>
  );
}

export function TurnoResumen({ turno }: { turno: TurnoSummary }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-bata-suave">
        Abrió {turno.openedByName}, {formatDate(turno.openedAt)}.{' '}
        {turno.closedAt && `Cerró ${turno.closedByName}, ${formatDate(turno.closedAt)}.`}
      </p>
      <p>
        {turno.salesCount} {turno.salesCount === 1 ? 'venta' : 'ventas'}
        {turno.voidedCount > 0 &&
          ` · ${turno.voidedCount} ${turno.voidedCount === 1 ? 'anulada' : 'anuladas'}`}
      </p>
      <dl className="divide-y divide-linea">
        {turno.totals.map(({ method, amountCents }) => (
          <Line key={method} label={`Ventas: ${MEDIO_PAGO_NAMES[method]}`} cents={amountCents} />
        ))}
        <Line label="Efectivo inicial" cents={turno.initialCashCents} />
        {turno.incomeCents > 0 && <Line label="Ingresos" cents={turno.incomeCents} />}
        {turno.withdrawalCents > 0 && <Line label="Retiros" cents={-turno.withdrawalCents} />}
        {turno.expectedCashCents !== null && (
          <Line label="Efectivo esperado en el cajón" cents={turno.expectedCashCents} strong />
        )}
        {turno.countedCashCents !== null && (
          <Line label="Efectivo contado" cents={turno.countedCashCents} strong />
        )}
      </dl>
      {turno.countedCashCents !== null && turno.expectedCashCents !== null && (
        <p className="text-lg">
          <Difference counted={turno.countedCashCents} expected={turno.expectedCashCents} />
        </p>
      )}
      {turno.closingNote && <p>Observación: {turno.closingNote}</p>}
    </div>
  );
}
