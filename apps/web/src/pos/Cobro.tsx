import { useState, type ReactNode } from 'react';
import {
  cashSuggestions,
  MEDIO_PAGO_NAMES,
  MedioPagoSchema,
  settlePayments,
  type MedioPago,
  type PaymentInput,
  type Settlement,
} from '@codelabs-pos/shared';
import { Button, ChoiceButton, ErrorText, Field, Kbd } from '../components/ui';
import { centsToInput, formatPesos, parseMoney } from '../lib/forms';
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

export function Vuelto({ cents }: { cents: number }) {
  return (
    <p className="flex items-baseline justify-between text-lg font-semibold">
      Vuelto{' '}
      <span className="font-mono text-3xl font-bold whitespace-nowrap text-alerta">
        {formatPesos(cents)}
      </span>
    </p>
  );
}

/** Medio de pago, vuelto y botón de cobrar. F9 cobra directo en efectivo, justo. */
export function Cobro({
  totalCents,
  isPending,
  isQrAutomatic,
  onCharge,
  children,
}: {
  totalCents: number;
  isPending: boolean;
  /** El QR se genera con Mercado Pago, salvo que se elija registrarlo a mano. */
  isQrAutomatic: boolean;
  onCharge: (payments: PaymentInput[], isAutomatic: boolean) => void;
  /** Va justo arriba del botón de cobrar. */
  children?: ReactNode;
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

  const choose = (item: MedioPago | null) => {
    setMethod(item);
    setAmounts({});
    setIsManualQr(false);
  };

  return (
    <>
      <div role="group" aria-label="Medio de pago" className="grid grid-cols-3 gap-2">
        {[...METHODS, null].map((item) => (
          <ChoiceButton
            key={item ?? 'combinar'}
            isActive={method === item}
            className="text-cuerpo xl:min-h-15! tracking-tight"
            onClick={() => choose(item)}
          >
            {item ? MEDIO_PAGO_NAMES[item] : 'Combinar'}
          </ChoiceButton>
        ))}
      </div>
      {method === 'EFECTIVO' && totalCents > 0 && (
        <div className="space-y-2.5">
          <Field
            label="¿Con cuánto paga?"
            placeholder="Justo"
            inputMode="decimal"
            autoComplete="off"
            className="font-mono"
            value={amounts.EFECTIVO ?? ''}
            onChange={(event) => setAmount('EFECTIVO', event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            {['', ...cashSuggestions(totalCents).map(centsToInput)].map((text) => (
              <button
                key={text}
                type="button"
                aria-pressed={(amounts.EFECTIVO ?? '') === text}
                className="min-h-12 grow rounded-control border-2 border-probeta bg-tinta px-1 font-mono text-cuerpo font-medium tracking-tighter whitespace-nowrap hover:bg-panel-alto aria-pressed:border-reactivo"
                onClick={() => setAmount('EFECTIVO', text)}
              >
                {text ? formatPesos(parseMoney(text, 'Importe')) : 'Justo'}
              </button>
            ))}
          </div>
        </div>
      )}
      {method === null && (
        <div className="grid grid-cols-3 gap-2">
          {METHODS.map((item) => (
            <Field
              key={item}
              label={MEDIO_PAGO_NAMES[item]}
              inputMode="decimal"
              autoComplete="off"
              className="px-2! font-mono"
              value={amounts[item] ?? ''}
              onChange={(event) => setAmount(item, event.target.value)}
            />
          ))}
        </div>
      )}
      {method === 'QR' && isAutomatic && (
        <p className="text-bata-media">
          El QR sale con el importe exacto. Cuando el cliente paga, la venta se guarda sola.
        </p>
      )}
      <ErrorText error={error} />
      {settlement && !error && settlement.missingCents > 0 && (
        <p className="flex items-baseline justify-between text-lg font-semibold text-alerta">
          Faltan{' '}
          <span className="font-mono text-2xl font-bold">
            {formatPesos(settlement.missingCents)}
          </span>
        </p>
      )}
      {settlement &&
        !error &&
        (settlement.changeCents > 0 || amounts.EFECTIVO) &&
        settlement.missingCents === 0 && <Vuelto cents={settlement.changeCents} />}
      {canUseQr && (
        <label className="flex min-h-12 items-center gap-3 text-bata-menu">
          <input
            type="checkbox"
            className="size-5.5 shrink-0 accent-reactivo scheme-dark"
            checked={isManualQr}
            onChange={(event) => setIsManualQr(event.target.checked)}
          />
          Registrar a mano: ya vi el pago en el celular
        </label>
      )}
      {/* Siempre a la vista, aunque lo de arriba no entre. */}
      <div className="sticky bottom-0 z-10 mt-auto -mb-4 space-y-3 bg-panel pt-1 pb-4 lg:-mb-5 lg:pb-5">
        {children}
        <Button
          className="flex min-h-18! w-full items-center justify-center gap-3.5 rounded-2xl! text-xl"
          aria-keyshortcuts="F9"
          disabled={!canCharge}
          onClick={charge}
        >
          {isPending
            ? 'Cobrando…'
            : isAutomatic
              ? 'Mostrar QR'
              : totalCents > 0
                ? `Cobrar ${formatPesos(totalCents)}`
                : 'Cobrar'}
          <Kbd className="bg-reactivo-oscuro font-bold text-tinta">F9</Kbd>
        </Button>
      </div>
    </>
  );
}
