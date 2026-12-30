import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArqueoSchema,
  formatARS,
  PosStatusSchema,
  SessionInfoSchema,
  SucursalSchema,
  TurnoSummarySchema,
  type PosStatus,
  type TurnoSummary,
} from '@codelabs-pos/shared';
import { useSession, useSessionContext } from '../auth/session';
import { Pending } from '../components/States';
import { Button, Card, ChoiceButton, ErrorText, Field, SelectField } from '../components/ui';
import { getJson, sendJson } from '../lib/api';
import { parseMoney, readForm } from '../lib/forms';
import { CashCount } from './CashCount';
import { Difference, TurnoResumen } from './TurnoResumen';
import { useCashCount } from './useCashCount';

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
            <ChoiceButton
              key={caja.id}
              isActive={caja.id === status.caja?.id}
              className="min-h-20! text-lg"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(caja.id)}
            >
              {caja.name}
            </ChoiceButton>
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

function CountForm({
  turno,
  onClosed,
  onCounted,
}: {
  turno: TurnoSummary;
  onClosed: (turno: TurnoSummary) => void;
  onCounted: () => void;
}) {
  const count = useCashCount();
  const [note, setNote] = useState('');
  const close = useMutation({
    mutationFn: async () =>
      sendJson(
        'POST',
        '/turnos/cerrar',
        { turnoId: turno.id, ...count.read(), note },
        TurnoSummarySchema,
      ),
    onSuccess: onClosed,
  });
  const arqueo = useMutation({
    mutationFn: async () =>
      sendJson('POST', '/turnos/arqueos', { turnoId: turno.id, ...count.read() }, ArqueoSchema),
    onSuccess: () => {
      count.clear();
      onCounted();
    },
  });
  const isPending = close.isPending || arqueo.isPending;
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (isPending) return;
        arqueo.reset();
        close.mutate();
      }}
    >
      <CashCount count={count} />
      <Field
        label="Observación (opcional)"
        maxLength={300}
        autoComplete="off"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <ErrorText error={close.error ?? arqueo.error} />
      {arqueo.data && (
        <p role="status">
          Arqueo guardado: {formatARS(arqueo.data.countedCashCents)}.{' '}
          {arqueo.data.expectedCashCents !== null && (
            <Difference
              counted={arqueo.data.countedCashCents}
              expected={arqueo.data.expectedCashCents}
            />
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="warning" disabled={isPending}>
          Cerrar caja
        </Button>
        <Button
          variant="secondary"
          disabled={isPending}
          onClick={() => {
            close.reset();
            arqueo.mutate();
          }}
        >
          Guardar arqueo sin cerrar
        </Button>
      </div>
    </form>
  );
}

export function CerrarCaja({ onClosed }: { onClosed: (turno: TurnoSummary) => void }) {
  const turno = useQuery({
    queryKey: ['pos', 'turno'],
    queryFn: () => getJson('/turnos/actual', TurnoSummarySchema),
  });
  return (
    <Card>
      <h2 className="mb-4 text-xl font-bold">Contar y cerrar la caja</h2>
      {turno.data ? <ErrorText error={turno.error} /> : <Pending error={turno.error} />}
      {turno.data && (
        <div className="grid items-start gap-8 lg:grid-cols-[1fr_24rem]">
          <CountForm
            turno={turno.data}
            onClosed={onClosed}
            onCounted={() => void turno.refetch()}
          />
          <div className="space-y-3">
            <TurnoResumen turno={turno.data} />
            {turno.data.expectedCashCents === null && (
              <p className="text-sm text-bata-suave">
                Contá el efectivo. Al cerrar vas a ver si falta o sobra.
              </p>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

export function CajaCerrada({
  turno,
  onPrint,
  onDone,
}: {
  turno: TurnoSummary;
  onPrint: () => void;
  onDone: () => void;
}) {
  return (
    <Card>
      <div className="max-w-lg space-y-4">
        <h2 className="text-xl font-bold">{turno.cajaName}: cierre guardado</h2>
        <TurnoResumen turno={turno} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={onDone}>Listo</Button>
          <Button variant="secondary" onClick={onPrint}>
            Imprimir cierre
          </Button>
        </div>
      </div>
    </Card>
  );
}
