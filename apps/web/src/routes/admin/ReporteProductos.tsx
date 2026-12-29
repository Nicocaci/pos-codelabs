import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { formatARS, formatQuantity, ReporteProductosSchema } from '@codelabs-pos/shared';
import { DataTable } from '../../components/DataTable';
import { Pager } from '../../components/Pager';
import { ErrorText, Field } from '../../components/ui';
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
  // Sin ventas en el período, el aviso ya está arriba.
  if (!q && page === 1 && total === 0) return null;
  return (
    <div className="space-y-3">
      <h3 className="text-lg font-bold">Por producto</h3>
      <div className="max-w-md">
        <Field
          label="Buscar"
          type="search"
          placeholder="Nombre o código"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={120}
        />
      </div>
      <ErrorText error={reporte.error} />
      {reporte.isPending && <p>Cargando…</p>}
      {items?.length === 0 && <p className="text-bata/70">No hay productos para mostrar.</p>}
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
          className="ml-auto grid max-w-md grid-cols-2 gap-1 text-right"
          aria-label="Total por producto"
        >
          <dt>Todos los productos</dt>
          <dd className="font-mono">{formatARS(totals.productsCents)}</dd>
          <dt>Descuentos sobre el total</dt>
          <dd className="font-mono">{formatARS(-totals.saleDiscountCents)}</dd>
          <dt className="font-semibold">Total vendido</dt>
          <dd className="font-mono font-semibold">{formatARS(totals.totalCents)}</dd>
        </dl>
      )}
    </div>
  );
}
