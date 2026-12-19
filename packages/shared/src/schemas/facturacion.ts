import { z } from 'zod';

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
