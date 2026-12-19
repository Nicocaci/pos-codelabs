import { VentaSchema, type Venta } from '@codelabs-pos/shared';
import { getJson } from '../lib/api';

const POLL_MS = 700;
/** ARCA suele contestar en un par de segundos. Más no se puede hacer esperar al cliente. */
const MAX_WAIT_MS = 10_000;

export const isWaitingFactura = ({ factura }: Venta) =>
  factura?.status === 'PENDIENTE' && !factura.isDelayed;

/** Espera a que salga la factura de una venta recién cobrada. Si tarda, devuelve lo que haya. */
export async function waitForFactura(venta: Venta): Promise<Venta> {
  const deadline = Date.now() + MAX_WAIT_MS;
  let current = venta;
  while (isWaitingFactura(current) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    current = await getJson(`/ventas/${venta.id}`, VentaSchema).catch(() => current);
  }
  return current;
}

/** Comprobante autorizado que corresponde imprimir: el último que salió de la venta. */
export function findPrintable({ factura, notaCredito }: Venta) {
  return [notaCredito, factura].flatMap((comprobante) =>
    comprobante?.authorization ? [{ comprobante, authorization: comprobante.authorization }] : [],
  )[0];
}
