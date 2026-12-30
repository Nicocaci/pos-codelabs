import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { formatARS, formatQuantity, ReporteProductosSchema } from '@codelabs-pos/shared';
import { Block } from '../../components/Block';
import { DataTable } from '../../components/DataTable';
import { Pager } from '../../components/Pager';
import { Empty, Pending } from '../../components/States';
import { ErrorText, SearchField } from '../../components/ui';
import { getJson } from '../../lib/api';

export function ReporteProductos({ query }: { query: string }) {
  const [text, setText] = useState('');
  const [{ q, page }, setSearch] = useState({ q: '', page: 1 });

  useEffect(() => {
    const next = text.trim();
    if (next === q) return;
    const timer = setTimeout(() => setSearch({ q: next, page: 1 }), 250);
    return () => clearTimeout(timer);
  }, [text, q]);

  const params = new URLSearchParams({ ...(q ? { q } : {}), page: String(page) });
  const reporte = useQuery({
    queryKey: ['reportes', 'productos', query, q, page],
    queryFn: () => getJson(`/reportes/productos?${query}&${params}`, ReporteProductosSchema),
    placeholderData: keepPreviousData,
  });
  const { items, total, pageSize, totals } = reporte.data ?? {};
  if (!q && page === 1 && total === 0) {
    return <Empty>No hubo ventas en este período.</Empty>;
  }
  return (
    <Block title="Por producto">
      <SearchField
        label="Buscar"
        placeholder="Buscar por nombre o código"
        className="max-w-md"
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={120}
      />
      {reporte.data ? <ErrorText error={reporte.error} /> : <Pending error={reporte.error} />}
      {items?.length === 0 && <p className="text-bata-suave">No hay productos para mostrar.</p>}
      {items && items.length > 0 && (
        <DataTable
          label="Ventas por producto"
          columns={[
            { label: 'Producto' },
            { label: 'Unidades', isNumber: true },
            { label: 'Importe', isNumber: true },
          ]}
          rows={items.map((item) => ({
            key: item.productoId,
            cells: [item.name, formatQuantity(item.quantity), formatARS(item.totalCents)],
          }))}
        />
      )}
      {total !== undefined && pageSize !== undefined && (total > 0 || page > 1) && (
        <Pager
          page={page}
          pageSize={pageSize}
          total={total}
          onChange={(next) => setSearch({ q, page: next })}
        />
      )}
      {totals && !q && (
        <dl
          className="ml-auto grid w-full max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 border-t border-linea pt-4"
          aria-label="Total por producto"
        >
          <dt className="text-bata-suave">Todos los productos</dt>
          <dd className="text-right font-mono">{formatARS(totals.productsCents)}</dd>
          <dt className="text-bata-suave">Descuentos sobre el total</dt>
          <dd className="text-right font-mono">{formatARS(-totals.saleDiscountCents)}</dd>
          <dt className="font-bold">Total vendido</dt>
          <dd className="text-right font-mono font-bold">{formatARS(totals.totalCents)}</dd>
        </dl>
      )}
    </Block>
  );
}
