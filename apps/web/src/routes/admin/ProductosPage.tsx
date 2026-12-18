import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { formatARS, formatQuantity, ProductoPageSchema } from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { useSession } from '../../auth/session';
import { GroupSelect } from '../../components/GroupSelect';
import { Button, ErrorText, Field, SelectField } from '../../components/ui';
import { getJson } from '../../lib/api';
import { useProveedores, useRubros } from '../../lib/catalogo';

const NO_FILTERS = { q: '', rubroId: '', proveedorId: '', estado: 'activos', page: 1 };

export function ProductosPage() {
  const { sucursal } = useSession();
  const rubros = useRubros();
  const proveedores = useProveedores();
  const [text, setText] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  // Cambiar un filtro vuelve siempre a la primera página.
  const filter = (change: Partial<typeof NO_FILTERS>) =>
    setFilters((current) => ({ ...current, page: 1, ...change }));

  useEffect(() => {
    const q = text.trim();
    if (q === filters.q) return;
    const timer = setTimeout(() => setFilters((current) => ({ ...current, q, page: 1 })), 250);
    return () => clearTimeout(timer);
  }, [text, filters.q]);

  const params = new URLSearchParams(
    Object.entries(filters).flatMap(([key, value]) => (value === '' ? [] : [[key, String(value)]])),
  );
  const productos = useQuery({
    queryKey: ['productos', 'list', filters],
    queryFn: () => getJson(`/productos?${params}`, ProductoPageSchema),
    placeholderData: keepPreviousData,
  });
  const { items, total, pageSize } = productos.data ?? { items: [], total: 0, pageSize: 1 };
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xl font-bold">Productos</h2>
        <Link
          to="/admin/productos/nuevo"
          className="flex min-h-12 items-center rounded-xl bg-reactivo px-5 font-semibold text-tinta"
        >
          Nuevo producto
        </Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field
          label="Buscar"
          type="search"
          placeholder="Nombre o código"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={120}
          autoFocus
        />
        <GroupSelect
          label="Rubro"
          emptyLabel="Todos"
          groups={rubros.data ?? []}
          value={filters.rubroId}
          onChange={(event) => filter({ rubroId: event.target.value })}
        />
        <GroupSelect
          label="Proveedor"
          emptyLabel="Todos"
          groups={proveedores.data ?? []}
          value={filters.proveedorId}
          onChange={(event) => filter({ proveedorId: event.target.value })}
        />
        <SelectField
          label="Estado"
          value={filters.estado}
          onChange={(event) => filter({ estado: event.target.value })}
        >
          <option value="activos">Activos</option>
          <option value="inactivos">Desactivados</option>
        </SelectField>
      </div>
      <ErrorText error={productos.error ?? rubros.error ?? proveedores.error} />
      {productos.isPending && <p>Cargando…</p>}
      {productos.data && total === 0 && (
        <p className="text-bata/70">No hay productos para mostrar.</p>
      )}
      {items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl ring-1 ring-probeta">
            <table className="w-full text-left">
              <thead className="bg-probeta text-sm">
                <tr>
                  <th className="px-4 py-3">Producto</th>
                  <th className="px-4 py-3">Rubro</th>
                  <th className="px-4 py-3 text-right">Stock en {sucursal.name}</th>
                  <th className="px-4 py-3 text-right">Precio</th>
                </tr>
              </thead>
              <tbody>
                {items.map((producto) => (
                  <tr key={producto.id} className="border-t border-probeta/60 hover:bg-probeta/30">
                    <td className="px-4 py-2">
                      <Link
                        to={`/admin/productos/${producto.id}`}
                        className="block py-1 font-semibold underline-offset-4 hover:underline"
                      >
                        {producto.name}
                        <span className="block font-mono text-xs font-normal text-bata/60">
                          {producto.codes.join(' · ') || 'Sin código'}
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-sm text-bata/80">
                      {producto.rubro?.name ?? '—'}
                    </td>
                    <td
                      className={`px-4 py-2 text-right font-mono ${producto.stock.startsWith('-') ? 'text-alerta' : ''}`}
                    >
                      {formatQuantity(producto.stock)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono whitespace-nowrap">
                      {formatARS(producto.priceCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-bata/70">
              {total} {total === 1 ? 'producto' : 'productos'} · Página {filters.page} de {pages}
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={filters.page <= 1}
                onClick={() => filter({ page: filters.page - 1 })}
              >
                Anterior
              </Button>
              <Button
                variant="secondary"
                disabled={filters.page >= pages}
                onClick={() => filter({ page: filters.page + 1 })}
              >
                Siguiente
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
