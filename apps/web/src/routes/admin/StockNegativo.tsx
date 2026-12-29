import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { formatQuantity, StockNegativoSchema } from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { DataTable } from '../../components/DataTable';
import { Pager } from '../../components/Pager';
import { ErrorText } from '../../components/ui';
import { getJson } from '../../lib/api';

export function StockNegativo({ query }: { query: string }) {
  const [page, setPage] = useState(1);
  const stock = useQuery({
    queryKey: ['reportes', 'stock-negativo', query, page],
    queryFn: () =>
      getJson(`/reportes/stock-negativo?${query && `${query}&`}page=${page}`, StockNegativoSchema),
    placeholderData: keepPreviousData,
  });
  const { items, total, pageSize } = stock.data ?? {};
  return (
    <div className="space-y-3">
      <h3 className="text-lg font-bold">Stock negativo</h3>
      <p className="text-sm text-bata/70">Es el stock de ahora, sin importar el período.</p>
      <ErrorText error={stock.error} />
      {stock.isPending && <p>Cargando…</p>}
      {items?.length === 0 && <p className="text-bata/70">No hay productos con stock negativo.</p>}
      {items && items.length > 0 && (
        <DataTable
          label="Stock negativo"
          columns={[
            { label: 'Producto' },
            { label: 'Sucursal' },
            { label: 'Stock', isNumber: true },
          ]}
          rows={items.map((item) => ({
            key: `${item.productoId}-${item.sucursalId}`,
            cells: [
              <>
                <Link
                  to={`/admin/productos/${item.productoId}`}
                  className="font-semibold underline-offset-4 hover:underline"
                >
                  {item.name}
                </Link>
                {!item.isActive && <span className="text-sm text-bata/60"> · Desactivado</span>}
              </>,
              item.sucursalName,
              <span className="text-alerta">{formatQuantity(item.quantity)}</span>,
            ],
          }))}
        />
      )}
      {total !== undefined && pageSize !== undefined && (total > pageSize || page > 1) && (
        <Pager page={page} pageSize={pageSize} total={total} onChange={setPage} />
      )}
    </div>
  );
}
