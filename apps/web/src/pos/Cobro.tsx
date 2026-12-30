import { useState } from 'react';
import {
  cashSuggestions,
  formatARS,
  MEDIO_PAGO_NAMES,
  MedioPagoSchema,
  settlePayments,
  type MedioPago,
  type PaymentInput,
  type Settlement,
} from '@codelabs-pos/shared';
import { Button, ErrorText, Field } from '../components/ui';
import { centsToInput, parseMoney } from '../lib/forms';
import { useHotkeys } from './hotkeys';

const METHODS = MedioPagoSchema.options;

/** Medios elegidos. Con un solo medio y sin importe, se cobra justo. */
function readPayments(
  totalCents: number,
  method: MedioPago | null,
  amounts: Partial<Record<MedioPago, string>>,
): PaymentInput[] {
  if (method && (method !== 'EFECTIVO' || !amounts.EFECTIVO)) {
    return [{ method, amountCents: totalCents }];
  }
  return METHODS.filter((item) => !method || item === method).flatMap((item) => {
    const text = amounts[item]?.trim();
    const amountCents = text ? parseMoney(text, MEDIO_PAGO_NAMES[item]) : 0;
    return amountCents > 0 ? [{ method: item, amountCents }] : [];
  });
}

/** Medio de pago, vuelto y botón de cobrar. F9 cobra directo en efectivo, justo. */
export function Cobro({
  totalCents,
  isPending,
  isQrAutomatic,
  onCharge,
}: {
  totalCents: number;
  isPending: boolean;
  /** El QR se genera con Mercado Pago, salvo que se elija registrarlo a mano. */
  isQrAutomatic: boolean;
  onCharge: (payments: PaymentInput[], isAutomatic: boolean) => void;
}) {
  // null: pago combinado, con un importe por medio.
  const [method, setMethod] = useState<MedioPago | null>('EFECTIVO');
  const [amounts, setAmounts] = useState<Partial<Record<MedioPago, string>>>({});
  const [isManualQr, setIsManualQr] = useState(false);
  const setAmount = (item: MedioPago, text: string) =>
    setAmounts((current) => ({ ...current, [item]: text }));

  let payments: PaymentInput[] = [];
  let settlement: Settlement | null = null;
  let error: Error | null = null;
  try {
    payments = readPayments(totalCents, method, amounts);
    settlement = settlePayments(totalCents, payments);
    if (settlement.isOverpaid) {
      error = new Error('Los pagos superan el total. Solo el efectivo da vuelto.');
    }
  } catch (cause) {
    error = cause as Error;
  }
  const canCharge =
    totalCents > 0 && !isPending && !error && settlement !== null && settlement.missingCents === 0;
  const canUseQr = isQrAutomatic && payments.some((payment) => payment.method === 'QR');
  const isAutomatic = canUseQr && !isManualQr;
  const charge = () => {
    if (canCharge) onCharge(payments, isAutomatic);
  };
  useHotkeys({ F9: charge });

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {METHODS.map((item) => (
          <Button
            key={item}
            variant={method === item ? 'primary' : 'secondary'}
            aria-pressed={method === item}
            className="px-1! text-sm tracking-tight"
            onClick={() => {
              setMethod(item);
              setAmounts({});
              setIsManualQr(false);
            }}
          >
            {MEDIO_PAGO_NAMES[item]}
          </Button>
        ))}
        <Button
          variant={method === null ? 'primary' : 'secondary'}
          aria-pressed={method === null}
          className="px-1! text-sm"
          onClick={() => {
            setMethod(null);
            setAmounts({});
            setIsManualQr(false);
          }}
        >
          Combinar
        </Button>
      </div>
      {method === 'EFECTIVO' && totalCents > 0 && (
        <>
          <Field
            label="Paga con (vacío: justo)"
            inputMode="decimal"
            autoComplete="off"
            value={amounts.EFECTIVO ?? ''}
            onChange={(event) => setAmount('EFECTIVO', event.target.value)}
          />
          <div className="grid grid-cols-4 gap-2">
            {cashSuggestions(totalCents).map((cents) => (
              <Button
                key={cents}
                variant="secondary"
                className="px-0! font-mono text-sm whitespace-nowrap"
                onClick={() => setAmount('EFECTIVO', centsToInput(cents))}
              >
                {formatARS(cents).replace(',00', '')}
              </Button>
            ))}
          </div>
        </>
      )}
      {method === null && (
        <div className="grid grid-cols-3 gap-2">
          {METHODS.map((item) => (
            <Field
              key={item}
              label={MEDIO_PAGO_NAMES[item]}
              inputMode="decimal"
              autoComplete="off"
              value={amounts[item] ?? ''}
              onChange={(event) => setAmount(item, event.target.value)}
            />
          ))}
        </div>
      )}
      <ErrorText error={error} />
      {settlement && !error && settlement.missingCents > 0 && (
        <p className="text-alerta">
          Faltan <span className="font-mono">{formatARS(settlement.missingCents)}</span>
        </p>
      )}
      {settlement && settlement.changeCents > 0 && !error && (
        <p className="text-xl font-bold">
          Vuelto <span className="font-mono">{formatARS(settlement.changeCents)}</span>
        </p>
      )}
      {canUseQr && (
        <label className="flex min-h-12 items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-5 accent-reactivo"
            checked={isManualQr}
            onChange={(event) => setIsManualQr(event.target.checked)}
          />
          Registrar a mano: ya vi el pago en el celular
        </label>
      )}
      <Button className="min-h-16 w-full text-xl" disabled={!canCharge} onClick={charge}>
        {isPending ? 'Cobrando…' : isAutomatic ? 'Mostrar QR (F9)' : 'Cobrar (F9)'}
      </Button>
    </div>
  );
}
