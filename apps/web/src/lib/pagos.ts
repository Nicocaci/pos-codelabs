import { useQuery } from '@tanstack/react-query';
import { MEDIO_PAGO_NAMES, PagoParaResolverSchema, type ReporteVentas } from '@codelabs-pos/shared';
import { getJson } from './api';

const QR_NAMES = { CONFIRMADO: 'QR confirmado', MANUAL: 'QR manual' };

/** El QR sin confirmar se distingue del que confirmó Mercado Pago. */
export const medioName = ({
  method,
  qr,
}: Pick<ReporteVentas['medios'][number], 'method' | 'qr'>) =>
  qr ? QR_NAMES[qr] : MEDIO_PAGO_NAMES[method];

export const PARA_RESOLVER_KEY = ['pagos', 'para-resolver'];
export const CONEXION_KEY = ['pagos', 'conexion'];

/** Pagos con QR que necesitan una decisión. Se actualiza solo, para el aviso del menú. */
export function usePagosParaResolver() {
  return useQuery({
    queryKey: PARA_RESOLVER_KEY,
    queryFn: () => getJson('/pagos/para-resolver', PagoParaResolverSchema.array()),
    refetchInterval: 60_000,
  });
}
