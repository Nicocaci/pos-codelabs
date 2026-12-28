import { z } from 'zod';
import { IdSchema } from './common.js';
import { VentaSchema } from './ventas.js';

export const EstadoCobroQrSchema = z.enum([
  'PENDIENTE',
  'PAGADO',
  'CANCELADO',
  'VENCIDO',
  /** El cliente pagó, pero la venta no se pudo guardar. */
  'PARA_RESOLVER',
]);
export type EstadoCobroQr = z.infer<typeof EstadoCobroQrSchema>;

/** Cobro con QR dinámico, tal como lo sigue la caja. */
export const CobroQrSchema = z.object({
  id: IdSchema,
  status: EstadoCobroQrSchema,
  /** Parte de la venta que se paga con el QR. */
  amountCents: z.int(),
  /** Texto para dibujar el QR. null mientras Mercado Pago lo genera. */
  qrData: z.string().nullable(),
  /** Lo calcula la api: el reloj de la caja puede estar mal. */
  secondsLeft: z.int(),
  /** Se cobra con dinero de prueba. */
  isTest: z.boolean(),
  error: z.string().nullable(),
  /** La venta, cuando ya se pagó. */
  venta: VentaSchema.nullable(),
});
export type CobroQr = z.infer<typeof CobroQrSchema>;
