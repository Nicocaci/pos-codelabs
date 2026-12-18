import { addCents, BILLS, billsTotal, formatARS, toCents } from '@codelabs-pos/shared';
import { Button, Field } from '../components/ui';
import type { useCashCount } from './useCashCount';

function safeCents(text: string): number {
  try {
    return text ? toCents(text) : 0;
  } catch {
    return 0;
  }
}

export function CashCount({ count }: { count: ReturnType<typeof useCashCount> }) {
  const { isByBill, counts, setCounts, coins, setCoins, total, setTotal } = count;
  return (
    <div className="space-y-3">
      {isByBill ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {BILLS.map((value, index) => (
              <Field
                key={value}
                label={`Billetes de $ ${value.toLocaleString('es-AR', { useGrouping: 'always' })}`}
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                autoFocus={index === 0}
                value={counts[value] ?? ''}
                onChange={(event) =>
                  setCounts({ ...counts, [value]: event.target.value.replace(/\D/g, '') })
                }
              />
            ))}
            <Field
              label="Monedas y chicos ($)"
              inputMode="decimal"
              autoComplete="off"
              value={coins}
              onChange={(event) => setCoins(event.target.value)}
            />
          </div>
          <p className="text-lg font-bold">
            Contado{' '}
            <span className="font-mono">
              {formatARS(addCents(billsTotal(count.bills), safeCents(coins)))}
            </span>
          </p>
        </>
      ) : (
        <Field
          label="Efectivo contado"
          inputMode="decimal"
          autoComplete="off"
          hint="Contá todo lo que hay en el cajón, incluido el efectivo inicial."
          autoFocus
          value={total}
          onChange={(event) => setTotal(event.target.value)}
        />
      )}
      <Button variant="secondary" onClick={() => count.setIsByBill(!isByBill)}>
        {isByBill ? 'Escribir el total' : 'Contar por billete'}
      </Button>
    </div>
  );
}
