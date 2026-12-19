import { CustomerSchema, type Customer } from '@codelabs-pos/shared';

export interface CustomerInput {
  type: string;
  number: string;
}
export const NO_CUSTOMER: CustomerInput = { type: 'DNI', number: '' };

/** Documento cargado en el formulario, o un error para mostrar. */
export function readCustomer(input: CustomerInput): Customer {
  const result = CustomerSchema.safeParse(input);
  if (!result.success) throw new Error(result.error.issues[0]?.message);
  return result.data;
}
