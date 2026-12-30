import { useQuery, type keepPreviousData } from '@tanstack/react-query';
import { ReporteVentasSchema, StockNegativoSchema } from '@codelabs-pos/shared';
import { getJson } from './api';

/** Con `refetchInterval` se actualiza solo, para una pantalla que queda abierta. */
interface Options {
  refetchInterval?: number;
  placeholderData?: typeof keepPreviousData;
}

export const useReporteVentas = (query: string, options: Options = {}) =>
  useQuery({
    queryKey: ['reportes', 'ventas', query],
    queryFn: () => getJson(`/reportes/ventas?${query}`, ReporteVentasSchema),
    ...options,
  });

export const useStockNegativo = (query: string, page = 1, options: Options = {}) =>
  useQuery({
    queryKey: ['reportes', 'stock-negativo', query, page],
    queryFn: () =>
      getJson(`/reportes/stock-negativo?${query && `${query}&`}page=${page}`, StockNegativoSchema),
    ...options,
  });
