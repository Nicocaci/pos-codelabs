import { useMutation, useQuery } from '@tanstack/react-query';
import {
  formatARS,
  MEDIO_PAGO_NAMES,
  PosStatusSchema,
  SessionInfoSchema,
  SucursalSchema,
  TurnoSummarySchema,
  type PosStatus,
  type TurnoSummary,
} from '@codelabs-pos/shared';
import { useSession, useSessionContext } from '../auth/session';
import { Button, Card, ErrorText, Field, SelectField } from '../components/ui';
import { getJson, sendJson } from '../lib/api';
import { formatDate, parseMoney, readForm } from '../lib/forms';

function SucursalSelect() {
  const session = useSession();
  const { setSession } = useSessionContext();
  const sucursales = useQuery({
    queryKey: ['sucursales'],
    queryFn: () => getJson('/sucursales', SucursalSchema.array()),
  });
  const mutation = useMutation({
    mutationFn: (sucursalId: string) =>
      sendJson('POST', '/auth/sucursal', { sucursalId }, SessionInfoSchema),
    onSuccess: setSession,
  });
  const active = sucursales.data?.filter((sucursal) => sucursal.isActive) ?? [];
  if (active.length < 2) return null;

  return (
    <div className="max-w-sm space-y-2">
      <SelectField
        label="Sucursal de esta terminal"
        value={session.sucursal.id}
        disabled={mutation.isPending}
        onChange={(event) => mutation.mutate(event.target.value)}
      >
        {active.map((sucursal) => (
          <option key={sucursal.id} value={sucursal.id}>
            {sucursal.name}
          </option>
        ))}
      </SelectField>
      <ErrorText error={mutation.error} />
    </div>
  );
}

/** En qué sucursal y caja física está esta terminal. */
export function ElegirCaja({
  status,
  onChosen,
}: {
  status: PosStatus;
  onChosen: (status: PosStatus) => void;
}) {
  const { canChangeSucursal } = useSession();
  const mutation = useMutation({
    mutationFn: (cajaId: string) => sendJson('POST', '/pos/caja', { cajaId }, PosStatusSchema),
    onSuccess: onChosen,
  });
  return (
    <Card>
      <div className="space-y-4">
        <h2 className="text-xl font-bold">¿En qué caja estás?</h2>
        {canChangeSucursal && <SucursalSelect />}
        <div className="grid gap-3 sm:grid-cols-3">
          {status.cajas.map((caja) => (
            <Button
              key={caja.id}
              variant={caja.id === status.caja?.id ? 'primary' : 'secondary'}
              className="min-h-20 text-lg"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(caja.id)}
            >
              {caja.name}
            </Button>
          ))}
        </div>
        <ErrorText error={mutation.error} />
      </div>
    </Card>
  );
}

export function AbrirCaja({
  cajaName,
  onOpened,
}: {
  cajaName: string;
  onOpened: (status: PosStatus) => void;
}) {
  const mutation = useMutation({
    mutationFn: async (text: string) =>
      sendJson(
        'POST',
        '/turnos',
        { initialCashCents: parseMoney(text, 'Efectivo inicial') },
        PosStatusSchema,
      ),
    onSuccess: onOpened,
  });
  return (
    <Card>
      <form
        className="max-w-sm space-y-4"
        onSubmit={(event) => mutation.mutate(readForm(event)('cash'))}
      >
        <h2 className="text-xl font-bold">{cajaName} está cerrada</h2>
        <Field
          label="Efectivo inicial"
          name="cash"
          inputMode="decimal"
          autoComplete="off"
          hint="Lo que hay en el cajón para dar vuelto. Si no hay nada, poné 0."
          required
          autoFocus
        />
        <ErrorText error={mutation.error} />
        <Button type="submit" className="w-full" disabled={mutation.isPending}>
          Abrir caja
        </Button>
      </form>
    </Card>
  );
}

function Line({ label, cents, strong }: { label: string; cents: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-2 ${strong ? 'text-lg font-bold' : ''}`}>
      <dt>{label}</dt>
      <dd className="font-mono">{formatARS(cents)}</dd>
    </div>
  );
}

function Resumen({ turno }: { turno: TurnoSummary }) {
  const difference =
    turno.countedCashCents === null ? null : turno.countedCashCents - turno.expectedCashCents;
  return (
    <div className="space-y-3">
      <p className="text-sm text-bata/70">
        Abrió {turno.openedByName}, {formatDate(turno.openedAt)}.{' '}
        {turno.closedAt && `Cerró ${turno.closedByName}, ${formatDate(turno.closedAt)}.`}
      </p>
      <p>
        {turno.salesCount} {turno.salesCount === 1 ? 'venta' : 'ventas'}
        {turno.voidedCount > 0 &&
          ` · ${turno.voidedCount} ${turno.voidedCount === 1 ? 'anulada' : 'anuladas'}`}
      </p>
      <dl className="divide-y divide-probeta/60">
        {turno.totals.map(({ method, amountCents }) => (
          <Line key={method} label={MEDIO_PAGO_NAMES[method]} cents={amountCents} />
        ))}
        <Line label="Efectivo inicial" cents={turno.initialCashCents} />
        <Line label="Efectivo esperado en el cajón" cents={turno.expectedCashCents} strong />
        {turno.countedCashCents !== null && (
          <Line label="Efectivo contado" cents={turno.countedCashCents} strong />
        )}
      </dl>
      {difference !== null && (
        <p className={`text-lg font-bold ${difference === 0 ? 'text-reactivo' : 'text-alerta'}`}>
          {difference === 0
            ? 'La caja cierra justa.'
            : `${difference < 0 ? 'Faltan' : 'Sobran'} ${formatARS(Math.abs(difference))}`}
        </p>
      )}
    </div>
  );
}

export function CerrarCaja({ onClosed }: { onClosed: (turno: TurnoSummary) => void }) {
  const turno = useQuery({
    queryKey: ['pos', 'turno'],
    queryFn: () => getJson('/turnos/actual', TurnoSummarySchema),
  });
  const mutation = useMutation({
    mutationFn: async ({ turnoId, text }: { turnoId: string; text: string }) => {
      const body = { turnoId, countedCashCents: parseMoney(text, 'Efectivo contado') };
      return sendJson('POST', '/turnos/cerrar', body, TurnoSummarySchema);
    },
    onSuccess: onClosed,
  });
  return (
    <Card>
      <div className="max-w-lg space-y-4">
        <h2 className="text-xl font-bold">Cerrar caja</h2>
        {turno.isPending && <p>Cargando…</p>}
        <ErrorText error={turno.error} />
        {turno.data && (
          <>
            <Resumen turno={turno.data} />
            <form
              className="space-y-4"
              onSubmit={(event) =>
                mutation.mutate({ turnoId: turno.data.id, text: readForm(event)('cash') })
              }
            >
              <Field
                label="Efectivo contado"
                name="cash"
                inputMode="decimal"
                autoComplete="off"
                hint="Contá todo lo que hay en el cajón, incluido el efectivo inicial."
                required
                autoFocus
              />
              <ErrorText error={mutation.error} />
              <Button type="submit" variant="warning" disabled={mutation.isPending}>
                Cerrar caja
              </Button>
            </form>
          </>
        )}
      </div>
    </Card>
  );
}

export function CajaCerrada({ turno, onDone }: { turno: TurnoSummary; onDone: () => void }) {
  return (
    <Card>
      <div className="max-w-lg space-y-4">
        <h2 className="text-xl font-bold">{turno.cajaName}: cierre guardado</h2>
        <Resumen turno={turno} />
        <Button onClick={onDone}>Listo</Button>
      </div>
    </Card>
  );
}
