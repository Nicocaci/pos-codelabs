import { VentaSchema, type ClaseComprobante, type Venta } from '@codelabs-pos/shared';
import { getJson } from '../lib/api';

const POLL_MS = 500;
/** Lo que se hace esperar al cliente. Si ARCA tarda más, el ticket sale con la factura en trámite. */
export const MAX_WAIT_MS = 5000;

const isPending = ({ factura }: Venta) => factura?.status === 'PENDIENTE';

/**
 * Espera la factura de una venta recién cobrada. Aunque la api ya haya programado un
 * reintento, sigue consultando: el CAE puede llegar igual en esos segundos.
 */
export async function waitForFactura(venta: Venta): Promise<Venta> {
  const deadline = Date.now() + MAX_WAIT_MS;
  let current = venta;
  while (isPending(current) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(POLL_MS, deadline - Date.now())));
    current = await getJson(`/ventas/${venta.id}`, VentaSchema).catch(() => current);
  }
  return current;
}

/**
 * Comprobante autorizado que corresponde imprimir: el pedido, o el último que salió de la
 * venta (la nota de crédito, si la anularon).
 */
export function findPrintable({ factura, notaCredito }: Venta, kind?: ClaseComprobante) {
  const candidates = kind === 'FACTURA' ? [factura] : kind ? [notaCredito] : [notaCredito, factura];
  return candidates.flatMap((comprobante) =>
    comprobante?.authorization ? [{ comprobante, authorization: comprobante.authorization }] : [],
  )[0];
}
