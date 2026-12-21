/** Lo que respondió ARCA cuando algo salió mal. */
export interface ArcaMessage {
  code: string;
  text: string;
}

/**
 * - UNAVAILABLE: no respondió o falló de su lado. Se reintenta solo.
 * - CONFIG: hay que corregir algo (certificado, permisos, punto de venta). Reintentar no sirve
 *   y ARCA pide no hacerlo.
 */
export class ArcaError extends Error {
  override name = 'ArcaError';

  constructor(
    readonly kind: 'UNAVAILABLE' | 'CONFIG',
    message: string,
    readonly detail: {
      code?: string;
      cause?: unknown;
      retryAfterMs?: number;
      /** Pedido que falló y cuánto tardó, para el log. */
      action?: string;
      elapsedMs?: number;
    } = {},
  ) {
    super(message, { cause: detail.cause });
  }
}
