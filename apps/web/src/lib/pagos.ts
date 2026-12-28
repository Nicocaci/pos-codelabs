import { useQuery } from '@tanstack/react-query';
import { PagoParaResolverSchema } from '@codelabs-pos/shared';
import { getJson } from './api';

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
