import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CashMovementSchema,
  formatARS,
  type CashMovement,
  type CashMovementType,
  type CreateCashMovement,
} from '@codelabs-pos/shared';
import { useSession } from '../auth/session';
import { Empty, Pending } from '../components/States';
import { Button, Card, ChoiceButton, ErrorText, Field } from '../components/ui';
import { ApiError, getJson, sendJson } from '../lib/api';
import { formatDate, parseMoney, readForm } from '../lib/forms';

const NAMES: Record<CashMovementType, string> = { INGRESO: 'Ingreso', RETIRO: 'Retiro' };
const REASONS: Record<CashMovementType, string[]> = {
  INGRESO: ['Cambio', 'Aporte del dueño'],
  RETIRO: ['Pago a proveedor', 'Retiro del dueño', 'Cambio'],
};

/** Sin respuesta o con un error del servidor no se sabe si quedó guardado. */
const isUncertain = (error: Error | null) =>
  error instanceof ApiError && (error.status === undefined || error.status >= 500);

function MovementForm({
  onSaved,
  onCheck,
}: {
  onSaved: (movement: CashMovement) => void;
  onCheck: () => void;
}) {
  const isCashier = useSession().user.role === 'CAJERO';
  const [type, setType] = useState<CashMovementType>('INGRESO');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const mutation = useMutation({
    mutationFn: (body: CreateCashMovement) =>
      sendJson('POST', '/turnos/movimientos', body, CashMovementSchema),
    onSuccess: onSaved,
  });
  const [formError, setFormError] = useState<Error | null>(null);

  if (isUncertain(mutation.error) && mutation.variables) {
    const pending = mutation.variables;
    return (
      <div className="space-y-3">
        <p className="text-alerta">
          No sabemos si el {NAMES[pending.type].toLowerCase()} de {formatARS(pending.amountCents)}{' '}
          se guardó. Reintentá: no se registra dos veces.
        </p>
        <div className="flex flex-wrap gap-2">
          {/* Mismo requestId: si ya estaba guardado, devuelve ese. */}
          <Button disabled={mutation.isPending} onClick={() => mutation.mutate(pending)}>
            Reintentar
          </Button>
          <Button variant="secondary" onClick={onCheck}>
            Ver los movimientos
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (mutation.isPending) return;
        try {
          const amountCents = parseMoney(amount, 'Importe');
          setFormError(null);
          mutation.mutate({ requestId: crypto.randomUUID(), type, amountCents, reason });
        } catch (error) {
          setFormError(error as Error);
        }
      }}
    >
      {isCashier ? (
        <p className="text-sm text-bata-suave">
          Para retirar efectivo, un encargado tiene que entrar con su PIN en «Cambiar cajero».
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {(['INGRESO', 'RETIRO'] as const).map((option) => (
            <ChoiceButton
              key={option}
              isActive={type === option}
              onClick={() => {
                setType(option);
                setReason('');
              }}
            >
              {NAMES[option]}
            </ChoiceButton>
          ))}
        </div>
      )}
      <Field
        label="Importe"
        inputMode="decimal"
        autoComplete="off"
        required
        autoFocus
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
      />
      <div className="space-y-2">
        <Field
          label="Motivo"
          maxLength={160}
          autoComplete="off"
          required
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          {REASONS[type].map((option) => (
            <Button key={option} variant="secondary" onClick={() => setReason(option)}>
              {option}
            </Button>
          ))}
        </div>
      </div>
      <ErrorText error={formError ?? mutation.error} />
      <Button type="submit" className="w-full" disabled={mutation.isPending}>
        Registrar {NAMES[type].toLowerCase()}
      </Button>
    </form>
  );
}

function MovementRow({
  movement,
  onPrint,
  onVoided,
}: {
  movement: CashMovement;
  onPrint: () => void;
  onVoided: () => void;
}) {
  const canVoid = useSession().user.role !== 'CAJERO' && !movement.voided;
  const [isVoiding, setIsVoiding] = useState(false);
  const mutation = useMutation({
    mutationFn: (reason: string) =>
      sendJson('POST', `/turnos/movimientos/${movement.id}/anular`, { reason }, CashMovementSchema),
    onSuccess: () => {
      setIsVoiding(false);
      onVoided();
    },
  });
  return (
    <li className="p-4 lg:px-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <MovementInfo movement={movement} />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={onPrint}>
            Imprimir
          </Button>
          {canVoid && !isVoiding && (
            <Button variant="warning" onClick={() => setIsVoiding(true)}>
              Anular
            </Button>
          )}
        </div>
      </div>
      {isVoiding && (
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => mutation.mutate(readForm(event)('reason'))}
        >
          <Field label="Motivo de la anulación" name="reason" maxLength={160} required autoFocus />
          <ErrorText error={mutation.error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="warning" disabled={mutation.isPending}>
              Anular el {NAMES[movement.type].toLowerCase()}
            </Button>
            <Button variant="secondary" onClick={() => setIsVoiding(false)}>
              Volver
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

export function MovementInfo({ movement }: { movement: CashMovement }) {
  const { type, amountCents, reason, createdAt, userName, voided } = movement;
  return (
    <div>
      <p className="font-semibold">
        {NAMES[type]}{' '}
        <span className={`font-mono ${voided ? 'line-through' : ''}`}>
          {formatARS(amountCents)}
        </span>{' '}
        · {reason}
      </p>
      <p className="text-sm text-bata-suave">
        {formatDate(createdAt)} · {userName}
      </p>
      {voided && (
        <p className="text-sm text-alerta">
          Anulado por {voided.userName}: {voided.reason}
        </p>
      )}
    </div>
  );
}

/** Ingresos y retiros de efectivo del turno abierto. */
export function Movimientos({
  onPrint,
  onChange,
}: {
  onPrint: (movement: CashMovement) => void;
  onChange: () => void;
}) {
  // Cambiar la clave vacía el formulario después de guardar.
  const [formKey, setFormKey] = useState(0);
  const movements = useQuery({
    queryKey: ['pos', 'movimientos'],
    queryFn: () => getJson('/turnos/movimientos', CashMovementSchema.array()),
  });
  const restart = () => {
    setFormKey((key) => key + 1);
    onChange();
  };
  return (
    <section className="grid items-start gap-4 md:grid-cols-[22rem_1fr]">
      <Card>
        <h2 className="mb-4 text-xl font-bold">Ingreso o retiro</h2>
        <MovementForm key={formKey} onSaved={restart} onCheck={restart} />
      </Card>
      <div className="space-y-3">
        <h2 className="text-xl font-bold">Movimientos de este turno</h2>
        {movements.data ? (
          <ErrorText error={movements.error} />
        ) : (
          <Pending error={movements.error} />
        )}
        {movements.data?.length === 0 && <Empty>Todavía no hay ingresos ni retiros.</Empty>}
        {movements.data && movements.data.length > 0 && (
          <ul className="divide-y divide-linea rounded-2xl bg-panel">
            {movements.data.map((movement) => (
              <MovementRow
                key={movement.id}
                movement={movement}
                onPrint={() => onPrint(movement)}
                onVoided={onChange}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
