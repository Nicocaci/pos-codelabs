import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ProveedorSchema, RubroSchema } from '@codelabs-pos/shared';
import { getJson } from './api';

export function useRubros() {
  return useQuery({
    queryKey: ['rubros'],
    queryFn: () => getJson('/rubros', RubroSchema.array()),
  });
}

export function useProveedores() {
  return useQuery({
    queryKey: ['proveedores'],
    queryFn: () => getJson('/proveedores', ProveedorSchema.array()),
  });
}

/** Después de un cambio masivo puede haber productos, rubros y proveedores distintos. */
export function useRefreshCatalog() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      ['productos', 'rubros', 'proveedores'].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key] }),
      ),
    );
}

export function formatIva(rate: number): string {
  return `${(rate / 100).toLocaleString('es-AR')} %`;
}
