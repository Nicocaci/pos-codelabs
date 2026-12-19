import { z } from 'zod';
import {
  hasTwoDecimals,
  EmailSchema,
  IdSchema,
  NameSchema,
  PasswordSchema,
  PinSchema,
  RolSchema,
} from './common.js';

const TicketWidthSchema = z.union([z.literal(58), z.literal(80)], 'Elegí 58 u 80 mm');

export const ComercioSchema = z.object({
  id: IdSchema,
  name: z.string(),
  ticketWidthMm: TicketWidthSchema,
  /** Tope de descuento del cajero, en porcentaje. */
  cashierDiscountPercent: z.number(),
});
export type Comercio = z.infer<typeof ComercioSchema>;

export const UpdateComercioSchema = z
  .object({
    name: NameSchema,
    ticketWidthMm: TicketWidthSchema,
    cashierDiscountPercent: z
      .number('Ingresá un porcentaje')
      .min(0, 'El tope no puede ser negativo')
      .max(100, 'El tope máximo es 100 %')
      .refine(hasTwoDecimals, 'El porcentaje admite hasta 2 decimales'),
  })
  .partial();
export type UpdateComercio = z.infer<typeof UpdateComercioSchema>;

/** Alta interna de Codelabs (comando o seed). No hay endpoint público. */
export const CreateComercioSchema = z.object({
  name: NameSchema,
  sucursalName: NameSchema.default('Casa central'),
  owner: z.object({ name: NameSchema, email: EmailSchema, password: PasswordSchema }),
});
export type CreateComercio = z.input<typeof CreateComercioSchema>;

const AddressSchema = z
  .string()
  .trim()
  .max(160, 'La dirección admite hasta 160 caracteres')
  .transform((value) => value || null)
  .nullable();

export const SucursalSchema = z.object({
  id: IdSchema,
  name: z.string(),
  address: z.string().nullable(),
  /** Punto de venta de ARCA. Sin él, la sucursal no factura. */
  salesPoint: z.int().nullable(),
  isActive: z.boolean(),
});
export type Sucursal = z.infer<typeof SucursalSchema>;

const SalesPointSchema = z
  .int('El punto de venta tiene que ser un número')
  .min(1, 'El punto de venta va de 1 a 99998')
  .max(99_998, 'El punto de venta va de 1 a 99998')
  .nullable();

export const CreateSucursalSchema = z.object({
  name: NameSchema,
  address: AddressSchema.optional(),
  salesPoint: SalesPointSchema.optional(),
});
export type CreateSucursal = z.infer<typeof CreateSucursalSchema>;

export const UpdateSucursalSchema = z
  .object({
    name: NameSchema,
    address: AddressSchema,
    salesPoint: SalesPointSchema,
    isActive: z.boolean(),
  })
  .partial();
export type UpdateSucursal = z.infer<typeof UpdateSucursalSchema>;

export const UsuarioSchema = z.object({
  id: IdSchema,
  name: z.string(),
  role: RolSchema,
  email: z.string().nullable(),
  sucursalId: IdSchema.nullable(),
  isActive: z.boolean(),
  hasPassword: z.boolean(),
  hasPin: z.boolean(),
});
export type Usuario = z.infer<typeof UsuarioSchema>;

/** El rol de dueño no se asigna desde el panel: lo crea Codelabs con el alta. */
export const AssignableRolSchema = z.enum(['ENCARGADO', 'CAJERO'], 'Elegí un rol válido');

export const CreateUsuarioSchema = z
  .object({
    name: NameSchema,
    role: AssignableRolSchema,
    sucursalId: IdSchema.nullable().optional(),
    email: EmailSchema.optional(),
    password: PasswordSchema.optional(),
    pin: PinSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const hasLogin = value.email !== undefined && value.password !== undefined;
    if ((value.email === undefined) !== (value.password === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [value.email === undefined ? 'email' : 'password'],
        message: 'Para entrar con email hacen falta el email y la contraseña',
      });
    } else if (value.role === 'ENCARGADO' && !hasLogin) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Un encargado necesita email y contraseña',
      });
    } else if (!hasLogin && value.pin === undefined) {
      ctx.addIssue({ code: 'custom', path: ['pin'], message: 'Cargá un PIN para el cajero' });
    }
  });
export type CreateUsuario = z.infer<typeof CreateUsuarioSchema>;

export const UpdateUsuarioSchema = z
  .object({
    name: NameSchema,
    role: AssignableRolSchema,
    sucursalId: IdSchema.nullable(),
    email: EmailSchema,
    isActive: z.boolean(),
  })
  .partial();
export type UpdateUsuario = z.infer<typeof UpdateUsuarioSchema>;

export const SetPinSchema = z.object({ pin: PinSchema });
export const SetPasswordSchema = z.object({ password: PasswordSchema });
