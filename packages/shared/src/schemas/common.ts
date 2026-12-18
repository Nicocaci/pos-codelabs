import { z } from 'zod';

export const IdSchema = z.uuid('El identificador no es válido');

export const NameSchema = z
  .string('Ingresá un nombre')
  .trim()
  .min(1, 'Ingresá un nombre')
  .max(80, 'El nombre admite hasta 80 caracteres');

export const EmailSchema = z
  .string('Ingresá un email')
  .trim()
  .toLowerCase()
  .pipe(z.email('El email no es válido').max(254, 'El email es demasiado largo'));

export const PasswordSchema = z
  .string('Ingresá una contraseña')
  .min(8, 'La contraseña tiene que tener al menos 8 caracteres')
  .max(128, 'La contraseña admite hasta 128 caracteres');

export const PinSchema = z
  .string('Ingresá el PIN')
  .regex(/^\d{4,6}$/, 'El PIN tiene que tener entre 4 y 6 números');

export const RolSchema = z.enum(['DUENO', 'ENCARGADO', 'CAJERO']);
export type Rol = z.infer<typeof RolSchema>;

export const hasTwoDecimals = (value: number) =>
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
