import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { formatARS, formatQuantity, ProductoPageSchema } from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { useSession } from '../../auth/session';
import { GroupSelect } from '../../components/GroupSelect';
import { Pager } from '../../components/Pager';
import { PageHeader } from '../../components/PageHeader';
import { Empty, Pending } from '../../components/States';
import { Button, ErrorText, LinkButton, SearchField, SelectField } from '../../components/ui';
import { getJson } from '../../lib/api';
import { useProveedores, useRubros } from '../../lib/catalogo';
import { plural } from '../../lib/forms';

const NO_FILTERS = { q: '', rubroId: '', proveedorId: '', estado: 'activos', page: 1 };

/** El negativo se marca también con el fondo, para encontrarlo de un vistazo. */
function Stock({ quantity }: { quantity: string }) {
  const text = formatQuantity(quantity);
  if (!quantity.startsWith('-')) return text;
  return (
    <span className="rounded-full bg-alerta-fondo px-2.5 py-0.5 font-bold text-alerta">{text}</span>
  );
}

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

  const isFiltered = Boolean(filters.q || filters.rubroId || filters.proveedorId);
  const count =
    filters.estado === 'activos'
      ? plural(total, 'activo', 'activos')
      : plural(total, 'desactivado', 'desactivados');
  const head = 'px-3 py-2.75 font-medium sm:px-4';
  const cell = 'px-3 py-1.5 sm:px-4';

  return (
    <section className="space-y-5">
      <PageHeader
        title="Productos"
        detail={productos.data && `${count}${isFiltered ? ' con estos filtros' : ''}`}
      >
        <LinkButton to="/admin/aumentos" variant="secondary">
          Aumentar precios
        </LinkButton>
        <LinkButton to="/admin/importar" variant="secondary">
          Importar Excel
        </LinkButton>
        <LinkButton to="/admin/productos/nuevo">Nuevo producto</LinkButton>
      </PageHeader>
      <div className="flex flex-wrap gap-2.5">
        <SearchField
          label="Buscar"
          placeholder="Buscar por nombre o código"
          className="flex-[3_1_17.5rem]"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={120}
          autoFocus
        />
        <GroupSelect
          label="Rubro"
          isLabelHidden
          className="flex-[1_1_10.5rem]"
          emptyLabel="Todos los rubros"
          groups={rubros.data ?? []}
          value={filters.rubroId}
          onChange={(event) => filter({ rubroId: event.target.value })}
        />
        <GroupSelect
          label="Proveedor"
          isLabelHidden
          className="flex-[1_1_14.5rem]"
          emptyLabel="Todos los proveedores"
          groups={proveedores.data ?? []}
          value={filters.proveedorId}
          onChange={(event) => filter({ proveedorId: event.target.value })}
        />
        <SelectField
          label="Estado"
          isLabelHidden
          className="flex-[1_1_7rem]"
          value={filters.estado}
          onChange={(event) => filter({ estado: event.target.value })}
        >
          <option value="activos">Activos</option>
          <option value="inactivos">Desactivados</option>
        </SelectField>
      </div>
      {productos.data ? (
        <ErrorText error={productos.error ?? rubros.error ?? proveedores.error} />
      ) : (
        <Pending error={productos.error} />
      )}
      {productos.data && total === 0 && (
        <Empty
          action={
            isFiltered && (
              <Button
                variant="secondary"
                onClick={() => {
                  setText('');
                  filter({ q: '', rubroId: '', proveedorId: '' });
                }}
              >
                Quitar los filtros
              </Button>
            )
          }
        >
          {isFiltered || filters.estado !== 'activos'
            ? 'No hay productos para mostrar.'
            : 'No hay productos activos. Cargá uno nuevo o importá tu lista desde un Excel.'}
        </Empty>
      )}
      {items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl bg-panel">
            {/* En pantallas angostas quedan el stock y el precio, que es lo que se consulta. */}
            <table className="w-full text-left" aria-label="Productos">
              <thead className="bg-tabla text-sm text-bata-suave">
                <tr>
                  <th scope="col" className={head}>
                    Producto
                  </th>
                  <th scope="col" className={`${head} hidden md:table-cell`}>
                    Rubro
                  </th>
                  <th scope="col" className={`${head} hidden lg:table-cell`}>
                    Proveedor
                  </th>
                  <th scope="col" className={`${head} text-right`}>
                    Stock<span className="max-sm:sr-only"> en {sucursal.name}</span>
                  </th>
                  <th scope="col" className={`${head} text-right`}>
                    Precio
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((producto) => (
                  <tr key={producto.id} className="border-t border-linea hover:bg-tabla">
                    <th scope="row" className={`${cell} font-semibold`}>
                      <Link
                        to={`/admin/productos/${producto.id}`}
                        className="flex min-h-11 flex-col justify-center wrap-anywhere hover:text-reactivo"
                      >
                        {producto.name}
                        <span className="font-mono text-xs font-normal text-bata-suave">
                          {producto.codes.join(' · ') || 'Sin código'}
                        </span>
                      </Link>
                    </th>
                    <td className={`${cell} hidden md:table-cell`}>
                      {producto.rubro?.name ?? '—'}
                    </td>
                    <td className={`${cell} hidden lg:table-cell`}>
                      {producto.proveedor?.name ?? '—'}
                    </td>
                    <td className={`${cell} text-right font-mono whitespace-nowrap`}>
                      <Stock quantity={producto.stock} />
                    </td>
                    <td className={`${cell} text-right font-mono whitespace-nowrap`}>
                      {formatARS(producto.priceCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            page={filters.page}
            pageSize={pageSize}
            total={total}
            onChange={(page) => filter({ page })}
          />
        </>
      )}
    </section>
  );
}
