import { useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { formatQuantity } from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { Block } from '../../components/Block';
import { DataTable } from '../../components/DataTable';
import { Pager } from '../../components/Pager';
import { Pending } from '../../components/States';
import { ErrorText } from '../../components/ui';
import { useStockNegativo } from '../../lib/reportes';

export function StockNegativo({ query }: { query: string }) {
  const [page, setPage] = useState(1);
  const stock = useStockNegativo(query, page, { placeholderData: keepPreviousData });
  const { items, total, pageSize } = stock.data ?? {};
  return (
    <Block title="Stock negativo">
      <p className="-mt-3 text-sm text-bata-suave">
        Es el stock de ahora, sin importar el período. Tocá un producto para ajustarlo.
      </p>
      {stock.data ? <ErrorText error={stock.error} /> : <Pending error={stock.error} />}
      {items?.length === 0 && (
        <p className="text-bata-suave">No hay productos con stock negativo.</p>
      )}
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
                  className="-my-2.75 inline-flex min-h-11 items-center font-semibold hover:text-reactivo"
                >
                  {item.name}
                </Link>
                {!item.isActive && <span className="text-sm text-bata-suave"> · Desactivado</span>}
              </>,
              item.sucursalName,
              <span className="font-bold text-alerta">{formatQuantity(item.quantity)}</span>,
            ],
          }))}
        />
      )}
      {total !== undefined && pageSize !== undefined && (total > pageSize || page > 1) && (
        <Pager page={page} pageSize={pageSize} total={total} onChange={setPage} />
      )}
    </Block>
  );
}
