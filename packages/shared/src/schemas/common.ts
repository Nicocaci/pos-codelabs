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

/**
 * Día ("2026-12-18"). Los años fuera de rango no se pueden convertir a un instante. Con
 * `abort`, un período no se controla si alguna de sus fechas no es válida.
 */
export const DaySchema = z.iso
  .date({ error: 'La fecha no es válida', abort: true })
  .refine((day) => day >= '2000-01-01' && day < '2100-01-01', {
    error: 'La fecha no es válida',
    abort: true,
  });
