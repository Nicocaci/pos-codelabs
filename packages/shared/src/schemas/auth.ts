import { z } from 'zod';
import { EmailSchema, IdSchema, PinSchema, RolSchema } from './common.js';

export const LoginRequestSchema = z.object({
  email: EmailSchema,
  // Sin reglas de largo mínimo: acá solo se compara con la contraseña guardada.
  password: z.string().min(1, 'Ingresá la contraseña').max(128, 'La contraseña es demasiado larga'),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const PinRequestSchema = z.object({ usuarioId: IdSchema, pin: PinSchema });
export type PinRequest = z.infer<typeof PinRequestSchema>;

export const ChangeSucursalRequestSchema = z.object({ sucursalId: IdSchema });
export type ChangeSucursalRequest = z.infer<typeof ChangeSucursalRequestSchema>;

export const SessionInfoSchema = z.object({
  user: z.object({ id: IdSchema, name: z.string(), role: RolSchema }),
  comercio: z.object({ id: IdSchema, name: z.string() }),
  sucursal: z.object({ id: IdSchema, name: z.string() }),
  /** true si se entró con PIN: la sesión solo habilita el POS. */
  isPinMode: z.boolean(),
  /** true si puede elegir en qué sucursal trabaja esta terminal. */
  canChangeSucursal: z.boolean(),
});
export type SessionInfo = z.infer<typeof SessionInfoSchema>;

export const AuthResponseSchema = z.object({
  accessToken: z.string(),
  session: SessionInfoSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

/** Empleados que pueden tomar la terminal con su PIN. */
export const PinUserSchema = z.object({ id: IdSchema, name: z.string(), role: RolSchema });
export type PinUser = z.infer<typeof PinUserSchema>;
