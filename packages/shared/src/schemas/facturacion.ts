import { z } from 'zod';
import { IdSchema } from './common.js';

const CUIT_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** Controla los 11 números y el dígito verificador de un CUIT o CUIL. */
export function isValidCuit(value: string): boolean {
  if (!/^\d{11}$/.test(value)) return false;
  const sum = CUIT_WEIGHTS.reduce((total, weight, i) => total + weight * Number(value[i]), 0);
  return (11 - (sum % 11)) % 11 === Number(value[10]);
}

/** "20123456786" → "20-12345678-6" */
export function formatCuit(cuit: string): string {
  return cuit.replace(/^(\d{2})(\d{8})(\d)$/, '$1-$2-$3');
}

export const CuitSchema = z
  .string('Ingresá el CUIT')
  .transform((value) => value.replace(/[\s.-]/g, ''))
  .refine(isValidCuit, 'El CUIT no es válido. Revisá los 11 números');

export const CondicionIvaSchema = z.enum(
  ['RESPONSABLE_INSCRIPTO', 'MONOTRIBUTO', 'EXENTO'],
  'Elegí la condición frente al IVA',
);
export type CondicionIva = z.infer<typeof CondicionIvaSchema>;
export const CONDICION_IVA_NAMES: Record<CondicionIva, string> = {
  RESPONSABLE_INSCRIPTO: 'IVA Responsable Inscripto',
  MONOTRIBUTO: 'Responsable Monotributo',
  EXENTO: 'IVA Exento',
};

export const AmbienteArcaSchema = z.enum(['HOMOLOGACION', 'PRODUCCION'], 'Elegí el ambiente');
export type AmbienteArca = z.infer<typeof AmbienteArcaSchema>;

export const DatosFiscalesSchema = z.object({
  cuit: CuitSchema,
  legalName: z
    .string('Ingresá la razón social')
    .trim()
    .min(1, 'Ingresá la razón social')
    .max(120, 'La razón social admite hasta 120 caracteres'),
  ivaCondition: CondicionIvaSchema,
  grossIncome: z
    .string('Ingresá el número de ingresos brutos')
    .trim()
    .min(1, 'Ingresá el número de ingresos brutos, o "Exento"')
    .max(40, 'Ingresos brutos admite hasta 40 caracteres'),
  activityStart: z.iso.date('Ingresá la fecha de inicio de actividades'),
  environment: AmbienteArcaSchema,
});
export type DatosFiscales = z.infer<typeof DatosFiscalesSchema>;

/** Estado de la facturación para el panel. Nunca incluye claves ni certificados. */
export const FacturacionSchema = z.object({
  /** null si todavía no se cargaron. */
  datos: DatosFiscalesSchema.nullable(),
  /** Certificado vigente del ambiente elegido. */
  certificate: z.object({ expiresAt: z.iso.datetime() }).nullable(),
  /** Hay un pedido generado y falta cargar su certificado. */
  hasPendingRequest: z.boolean(),
  /** Cada venta nueva crea su factura. */
  isEnabled: z.boolean(),
});
export type Facturacion = z.infer<typeof FacturacionSchema>;

/** Pedido de certificado (CSR) para subir a ARCA. No contiene la clave privada. */
export const PedidoCertificadoSchema = z.object({ fileName: z.string(), csr: z.string() });
export type PedidoCertificado = z.infer<typeof PedidoCertificadoSchema>;

export const UploadCertificadoSchema = z.object({
  certificate: z
    .string('Pegá el certificado')
    .trim()
    .min(1, 'Pegá el certificado')
    .max(20_000, 'Ese texto no es un certificado'),
});
export type UploadCertificado = z.infer<typeof UploadCertificadoSchema>;

export const SetFacturacionSchema = z.object({ isEnabled: z.boolean() });
export type SetFacturacion = z.infer<typeof SetFacturacionSchema>;

/** Resultado de probar la conexión: último número que ARCA tiene de cada punto de venta. */
export const PruebaArcaSchema = z.array(
  z.object({ sucursalName: z.string(), salesPoint: z.int(), lastNumber: z.int() }),
);
export type PruebaArca = z.infer<typeof PruebaArcaSchema>;

// Comprobantes

export const CustomerSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('DNI'),
    number: z
      .string('Ingresá el DNI')
      .transform((value) => value.replace(/[\s.]/g, ''))
      .refine((value) => /^\d{6,8}$/.test(value), 'El DNI no es válido'),
  }),
  z.object({ type: z.literal('CUIL'), number: CuitSchema }),
  z.object({ type: z.literal('CUIT'), number: CuitSchema }),
]);
export type Customer = z.infer<typeof CustomerSchema>;

export const ClaseComprobanteSchema = z.enum(['FACTURA', 'NOTA_CREDITO']);
export type ClaseComprobante = z.infer<typeof ClaseComprobanteSchema>;
export const CLASE_COMPROBANTE_NAMES: Record<ClaseComprobante, string> = {
  FACTURA: 'Factura',
  NOTA_CREDITO: 'Nota de crédito',
};
export const LetraComprobanteSchema = z.enum(['B', 'C']);
export type LetraComprobante = z.infer<typeof LetraComprobanteSchema>;
export const EstadoComprobanteSchema = z.enum([
  'PENDIENTE',
  'AUTORIZADO',
  'RECHAZADO',
  'CANCELADO',
]);
export type EstadoComprobante = z.infer<typeof EstadoComprobanteSchema>;

/** Códigos de ARCA. */
export const VOUCHER_TYPES = {
  FACTURA: { B: 6, C: 11 },
  NOTA_CREDITO: { B: 8, C: 13 },
} as const satisfies Record<ClaseComprobante, Record<LetraComprobante, number>>;

/** "00003-00000125" */
export function formatVoucherNumber(salesPoint: number, number: number): string {
  return `${String(salesPoint).padStart(5, '0')}-${String(number).padStart(8, '0')}`;
}

/** Datos del comercio tal como salieron impresos. */
export const IssuerSchema = DatosFiscalesSchema.omit({ environment: true }).extend({
  address: z.string(),
});
export type Issuer = z.infer<typeof IssuerSchema>;

/** Lo que autorizó ARCA, con todo lo que lleva el ticket. */
export const AutorizacionSchema = z.object({
  letter: LetraComprobanteSchema,
  salesPoint: z.int(),
  number: z.int(),
  issueDate: z.iso.date(),
  ivaCents: z.int(),
  cae: z.string(),
  caeExpiresAt: z.iso.date(),
  issuer: IssuerSchema,
  qrUrl: z.string(),
});
export type Autorizacion = z.infer<typeof AutorizacionSchema>;

export const ComprobanteSchema = z.object({
  id: IdSchema,
  kind: ClaseComprobanteSchema,
  status: EstadoComprobanteSchema,
  /** Emitido en el ambiente de prueba: no tiene valor fiscal. */
  isTest: z.boolean(),
  customer: z.object({ type: z.string(), number: z.string() }).nullable(),
  /** null mientras no esté autorizado. */
  authorization: AutorizacionSchema.nullable(),
  /** Pendiente, y ARCA no está respondiendo: no tiene sentido esperarlo. */
  isDelayed: z.boolean(),
  error: z.string().nullable(),
});
export type Comprobante = z.infer<typeof ComprobanteSchema>;

export const ComprobanteRowSchema = ComprobanteSchema.pick({
  id: true,
  kind: true,
  status: true,
  isTest: true,
  customer: true,
  error: true,
}).extend({
  createdAt: z.iso.datetime(),
  sucursalName: z.string(),
  ventaId: IdSchema,
  ventaNumber: z.int(),
  totalCents: z.int(),
  /** "B 00003-00000125"; null si todavía no tiene número. */
  number: z.string().nullable(),
  cae: z.string().nullable(),
});
export type ComprobanteRow = z.infer<typeof ComprobanteRowSchema>;

/** Lo que necesita atención, para el panel. */
export const ResumenComprobantesSchema = z.object({
  pendingCount: z.int(),
  oldestPendingAt: z.iso.datetime().nullable(),
  rejectedCount: z.int(),
  /** Por qué no se está pudiendo emitir. */
  problem: z
    .object({
      message: z.string(),
      /** No se reintenta solo: hay que corregir algo. */
      isBlocked: z.boolean(),
    })
    .nullable(),
});
export type ResumenComprobantes = z.infer<typeof ResumenComprobantesSchema>;

/** De los más nuevos a los más viejos. `after` pide los que siguen a uno. */
export const ComprobanteQuerySchema = z.object({
  filter: z.enum(['TODOS', 'SIN_EMITIR']).default('TODOS'),
  after: IdSchema.optional(),
});
export type ComprobanteQuery = z.infer<typeof ComprobanteQuerySchema>;

/** Al reintentar uno rechazado se puede corregir el documento del cliente. */
export const RetryComprobanteSchema = z.object({ customer: CustomerSchema.optional() });
export type RetryComprobante = z.infer<typeof RetryComprobanteSchema>;
