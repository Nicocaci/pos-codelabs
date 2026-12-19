import type { CustomerInput } from '../lib/customer';
import { Field, SelectField } from './ui';

export function CustomerFields({
  value,
  onChange,
}: {
  value: CustomerInput;
  onChange: (value: CustomerInput) => void;
}) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-2">
      <SelectField
        label="Documento"
        value={value.type}
        onChange={(event) => onChange({ ...value, type: event.target.value })}
      >
        {['DNI', 'CUIL', 'CUIT'].map((type) => (
          <option key={type}>{type}</option>
        ))}
      </SelectField>
      <Field
        label="Número del cliente"
        inputMode="numeric"
        autoComplete="off"
        maxLength={14}
        value={value.number}
        onChange={(event) => onChange({ ...value, number: event.target.value })}
      />
    </div>
  );
}
