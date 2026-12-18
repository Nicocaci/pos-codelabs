import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PosStatusSchema, type PosStatus } from '@codelabs-pos/shared';
import { useSession } from '../auth/session';
import { getJson } from '../lib/api';

/** Caja, turno y permisos de la terminal. Depende de quién atiende y de la sucursal. */
export function usePosStatus() {
  const { user, sucursal } = useSession();
  const queryClient = useQueryClient();
  const queryKey = ['pos', 'estado', user.id, sucursal.id];
  const query = useQuery({ queryKey, queryFn: () => getJson('/pos/estado', PosStatusSchema) });
  return {
    query,
    setStatus: (status: PosStatus) => queryClient.setQueryData(queryKey, status),
    refresh: () => queryClient.invalidateQueries({ queryKey: ['pos'] }),
  };
}
