import { z } from 'zod';
import { IdSchema } from './common.js';
import { EstadoDevolucionSchema, VentaSchema } from './ventas.js';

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

/** El cobro que quedó sin terminar en esta caja, por ejemplo al cerrar la ventana. */
export const CobroEnCursoSchema = z.object({ cobro: CobroQrSchema.nullable() });
export type CobroEnCurso = z.infer<typeof CobroEnCursoSchema>;

// Conexión con Mercado Pago

/** Provincias con el nombre que exige Mercado Pago, y su código ISO. */
export const PROVINCIAS = {
  'Buenos Aires': 'AR-B',
  'Capital Federal': 'AR-C',
  Catamarca: 'AR-K',
  Chaco: 'AR-H',
  Chubut: 'AR-U',
  Corrientes: 'AR-W',
  Córdoba: 'AR-X',
  'Entre Ríos': 'AR-E',
  Formosa: 'AR-P',
  Jujuy: 'AR-Y',
  'La Pampa': 'AR-L',
  'La Rioja': 'AR-F',
  Mendoza: 'AR-M',
  Misiones: 'AR-N',
  Neuquén: 'AR-Q',
  'Río Negro': 'AR-R',
  Salta: 'AR-A',
  'San Juan': 'AR-J',
  'San Luis': 'AR-D',
  'Santa Cruz': 'AR-Z',
  'Santa Fe': 'AR-S',
  'Santiago del Estero': 'AR-G',
  'Tierra del Fuego': 'AR-V',
  Tucumán: 'AR-T',
} as const;
export type Provincia = keyof typeof PROVINCIAS;
export const ProvinciaSchema = z.enum(
  Object.keys(PROVINCIAS) as [Provincia, ...Provincia[]],
  'Elegí la provincia',
);

const text = (message: string, max: number) =>
  z.string(message).trim().min(1, message).max(max, `Admite hasta ${max} caracteres`);
const OUTSIDE = 'La ubicación en el mapa tiene que estar en la Argentina';

/** Dirección de una sucursal, como la pide Mercado Pago. Las coordenadas son obligatorias. */
export const MpLocationSchema = z.object({
  street: text('Ingresá la calle', 100),
  number: text('Ingresá la altura', 10),
  state: ProvinciaSchema,
  city: text('Ingresá la ciudad', 100),
  latitude: z.number(OUTSIDE).min(-56, OUTSIDE).max(-21, OUTSIDE),
  longitude: z.number(OUTSIDE).min(-74, OUTSIDE).max(-53, OUTSIDE),
});
export type MpLocation = z.infer<typeof MpLocationSchema>;

/** Lee coordenadas copiadas de Google Maps: "-34.6037, -58.3816". */
export function parseCoordinates(value: string): { latitude: number; longitude: number } | null {
  const match = /^\s*\(?\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/.exec(value);
  return match ? { latitude: Number(match[1]), longitude: Number(match[2]) } : null;
}

export const ConexionMpSchema = z.object({
  /** Codelabs configuró la aplicación de Mercado Pago en este servidor. */
  isAvailable: z.boolean(),
  account: z
    .object({
      mpUserId: z.string(),
      isTest: z.boolean(),
      /** Lo que hay que resolver para seguir cobrando. */
      problem: z.string().nullable(),
    })
    .nullable(),
  sucursales: z.array(
    z.object({
      id: IdSchema,
      name: z.string(),
      address: z.string().nullable(),
      location: MpLocationSchema.nullable(),
      /** Ya está creada en Mercado Pago. */
      isReady: z.boolean(),
      cajas: z.array(z.object({ id: IdSchema, name: z.string(), isReady: z.boolean() })),
    }),
  ),
});
export type ConexionMp = z.infer<typeof ConexionMpSchema>;

export const PedidoConexionSchema = z.object({ url: z.url() });
export const AuthorizeMpSchema = z.object({
  code: z.string().min(1, 'Falta el código de Mercado Pago').max(500),
  state: z.string().min(1, 'Falta el código de Mercado Pago').max(200),
});
export type AuthorizeMp = z.infer<typeof AuthorizeMpSchema>;
export const CiudadesQuerySchema = z.object({ provincia: ProvinciaSchema });
export type CiudadesQuery = z.infer<typeof CiudadesQuerySchema>;
export const CiudadesSchema = z.array(z.string());

// Pagos para resolver

export const PagoParaResolverSchema = z.object({
  id: IdSchema,
  /** Entró un pago y la venta no se guardó, o falta devolver el de una venta anulada. */
  kind: z.enum(['PAGO_SIN_VENTA', 'DEVOLUCION']),
  createdAt: z.iso.datetime(),
  amountCents: z.int(),
  sucursalName: z.string(),
  cajaName: z.string(),
  userName: z.string(),
  ventaNumber: z.int().nullable(),
  items: z.array(z.object({ name: z.string(), quantity: z.string() })),
  error: z.string().nullable(),
  refundStatus: EstadoDevolucionSchema.nullable(),
});
export type PagoParaResolver = z.infer<typeof PagoParaResolverSchema>;
