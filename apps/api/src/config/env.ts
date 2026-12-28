import { z } from 'zod';

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  CORS_ORIGIN: z.string().optional(),
  JWT_SECRET: z.string().min(32, 'Tiene que tener al menos 32 caracteres'),
  /** Cifra las claves y certificados de ARCA de cada comercio. Si se pierde, hay que volver a cargarlos. */
  ENCRYPTION_KEY: z
    .string()
    .refine(
      (value) => Buffer.from(value, 'base64url').length === 32,
      'Tienen que ser 32 bytes en base64url',
    ),
  /** Clave del webhook de Mercado Pago. Sin ella se rechazan los avisos y los pagos se consultan. */
  MP_WEBHOOK_SECRET: z.string().optional(),
  /** Aplicación de Codelabs en Mercado Pago. Sin estos datos, el dueño no puede conectar su cuenta. */
  MP_CLIENT_ID: z.string().optional(),
  MP_CLIENT_SECRET: z.string().optional(),
  /** Página del panel a la que vuelve Mercado Pago. Igual a la cargada en la aplicación. */
  MP_REDIRECT_URI: z.union([z.url({ protocol: /^https$/ }), z.literal('')]).optional(),
});

export type Env = z.infer<typeof EnvSchema>;

/** Token de inyección para la configuración validada. */
export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Variables de entorno inválidas:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
