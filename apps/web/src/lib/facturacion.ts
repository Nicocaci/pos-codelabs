import { useQuery } from '@tanstack/react-query';
import { ResumenComprobantesSchema } from '@codelabs-pos/shared';
import { getJson } from './api';

/** Lo que está sin emitir. Se actualiza solo, para que el aviso del menú esté al día. */
export function useResumenFacturas() {
  return useQuery({
    queryKey: ['facturas', 'resumen'],
    queryFn: () => getJson('/facturacion/resumen', ResumenComprobantesSchema),
    refetchInterval: 60_000,
  });
}
