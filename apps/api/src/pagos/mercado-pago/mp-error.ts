/**
 * - UNAVAILABLE: no contestó o falló de su lado. No se sabe si hizo lo que se le pidió.
 * - AUTH: no acepta el token del comercio.
 * - REJECTED: contestó que no se puede.
 */
export class MpError extends Error {
  override name = 'MpError';

  constructor(
    readonly kind: 'UNAVAILABLE' | 'AUTH' | 'REJECTED',
    message: string,
    readonly detail: { status?: number; code?: string; reason?: string; cause?: unknown } = {},
  ) {
    super(message, { cause: detail.cause });
  }
}

/** Para el log: qué falló, sin el token ni datos de la venta. */
export function describeMpError({ message, detail }: MpError): string {
  const { status, code, reason, cause } = detail;
  return [
    message,
    status && `HTTP ${status}`,
    code && `código ${code}`,
    reason,
    cause instanceof Error && `causa: ${cause.message}`,
  ]
    .filter(Boolean)
    .join(' · ');
}
