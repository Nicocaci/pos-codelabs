import type { ComponentProps } from 'react';
import { SelectField } from './ui';

interface Group {
  id: string;
  name: string;
  isActive: boolean;
}

/** Selector de rubro o proveedor. `emptyLabel` es la opción sin elegir. */
export function GroupSelect({
  groups,
  emptyLabel,
  ...props
}: { groups: Group[]; emptyLabel: string } & ComponentProps<typeof SelectField>) {
  return (
    <SelectField {...props}>
      <option value="">{emptyLabel}</option>
      {groups.map(({ id, name, isActive }) => (
        <option key={id} value={id}>
          {isActive ? name : `${name} (desactivado)`}
        </option>
      ))}
    </SelectField>
  );
}
