import { useState } from 'react';
import { DiscountSchema, type Discount } from '@codelabs-pos/shared';
import { Button, ErrorText, Field, SelectField } from '../components/ui';
import { parseMoney, readForm } from '../lib/forms';
import type { CartItem } from './cart';

function readDiscount(type: string, text: string): Discount {
  const value = type === 'PERCENT' ? Number(text.replace(',', '.')) : parseMoney(text, 'Descuento');
  const result = DiscountSchema.safeParse({ type, value });
  if (!result.success) throw new Error(result.error.issues[0]?.message ?? 'Descuento inválido');
  return result.data;
}

/** Descuento sobre el producto seleccionado o sobre toda la venta. */
export function DiscountForm({
  item,
  maxPercent,
  onApply,
  onClose,
}: {
  item: CartItem | undefined;
  maxPercent: number | null;
  onApply: (target: 'item' | 'total', discount: Discount | null) => void;
  onClose: () => void;
}) {
  const [target, setTarget] = useState<'item' | 'total'>('total');
  const [error, setError] = useState<Error | null>(null);

  return (
    <form
      className="space-y-3 rounded-2xl bg-probeta/40 p-4 ring-1 ring-probeta"
      onSubmit={(event) => {
        const field = readForm(event);
        try {
          onApply(target, readDiscount(field('type'), field('value')));
        } catch (cause) {
          setError(cause as Error);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label="Descuento sobre"
          value={target}
          onChange={(event) => setTarget(event.target.value === 'item' ? 'item' : 'total')}
        >
          <option value="total">Toda la venta</option>
          {item && <option value="item">{item.name}</option>}
        </SelectField>
        <SelectField label="Tipo" name="type">
          <option value="PERCENT">Porcentaje</option>
          <option value="AMOUNT">Pesos</option>
        </SelectField>
        <Field
          label="Valor"
          name="value"
          inputMode="decimal"
          autoComplete="off"
          hint={
            maxPercent === null ? undefined : `Tu tope es ${maxPercent.toLocaleString('es-AR')} %`
          }
          required
          autoFocus
        />
      </div>
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Aplicar</Button>
        <Button variant="secondary" onClick={() => onApply(target, null)}>
          Quitar descuento
        </Button>
        <Button variant="secondary" onClick={onClose}>
          Volver
        </Button>
      </div>
    </form>
  );
}
