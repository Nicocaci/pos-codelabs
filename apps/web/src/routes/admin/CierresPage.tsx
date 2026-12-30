import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { CajaSchema, CierreSchema, formatARS } from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { useSession } from '../../auth/session';
import { ListCell, ListName, ListRow, ListTable } from '../../components/ListTable';
import { PageHeader } from '../../components/PageHeader';
import { Empty, Pending } from '../../components/States';
import { Button, ErrorText, Field, SelectField } from '../../components/ui';
import { getJson } from '../../lib/api';
import { formatDate } from '../../lib/forms';
import { Difference } from '../../pos/TurnoResumen';

const PAGE_SIZE = 50;
const NO_FILTERS = { from: '', to: '', sucursalId: '', cajaId: '' };

export function CierresPage() {
  const { canChangeSucursal, sucursal } = useSession();
  const [filters, setFilters] = useState(NO_FILTERS);
  const cajas = useQuery({
    queryKey: ['cajas'],
    queryFn: () => getJson('/cajas', CajaSchema.array()),
  });
  const cierres = useInfiniteQuery({
    queryKey: ['cierres', filters],
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams(
        Object.entries({ ...filters, after: pageParam }).filter(([, value]) => value),
      ).toString();
      return getJson(`/cierres${query && `?${query}`}`, CierreSchema.array());
    },
    initialPageParam: '',
    getNextPageParam: (page) => (page.length === PAGE_SIZE ? page.at(-1)?.id : undefined),
  });
  const items = cierres.data?.pages.flat() ?? [];
  const set = (changes: Partial<typeof NO_FILTERS>) => setFilters({ ...filters, ...changes });

  // Con sucursal asignada solo se ven sus cierres: no hay nada para elegir.
  const sucursalId = canChangeSucursal ? filters.sucursalId : sucursal.id;
  const sucursales = new Map(cajas.data?.map((caja) => [caja.sucursal.id, caja.sucursal.name]));
  const visibleCajas = cajas.data?.filter((caja) => !sucursalId || caja.sucursal.id === sucursalId);

  return (
    <section className="space-y-5">
      <PageHeader title="Cierres de caja" />
      <div className="grid grid-cols-2 items-end gap-2.5 md:grid-cols-4">
        <Field
          label="Desde"
          type="date"
          value={filters.from}
          onChange={(event) => set({ from: event.target.value })}
        />
        <Field
          label="Hasta"
          type="date"
          value={filters.to}
          onChange={(event) => set({ to: event.target.value })}
        />
        {canChangeSucursal && sucursales.size > 1 && (
          <SelectField
            label="Sucursal"
            isLabelHidden
            value={filters.sucursalId}
            onChange={(event) => set({ sucursalId: event.target.value, cajaId: '' })}
          >
            <option value="">Todas las sucursales</option>
            {[...sucursales].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </SelectField>
        )}
        {(visibleCajas?.length ?? 0) > 1 && (
          <SelectField
            label="Caja"
            isLabelHidden
            value={filters.cajaId}
            onChange={(event) => set({ cajaId: event.target.value })}
          >
            <option value="">Todas las cajas</option>
            {visibleCajas?.map((caja) => (
              <option key={caja.id} value={caja.id}>
                {sucursalId ? caja.name : `${caja.sucursal.name} · ${caja.name}`}
              </option>
            ))}
          </SelectField>
        )}
      </div>
      {cierres.data ? (
        <ErrorText error={cierres.error ?? cajas.error} />
      ) : (
        <Pending error={cierres.error} />
      )}
      {cierres.data && items.length === 0 && <Empty>No hay cierres para mostrar.</Empty>}
      {items.length > 0 && (
        <ListTable
          label="Cierres de caja"
          columns={[
            { label: 'Caja' },
            { label: 'Apertura' },
            { label: 'Cierre' },
            { label: 'Contado', isNumber: true },
            { label: 'Diferencia' },
          ]}
        >
          {items.map((cierre) => (
            <ListRow key={cierre.id}>
              <ListName>
                <Link
                  to={`/admin/cierres/${cierre.id}`}
                  className="inline-flex min-h-11 items-center hover:text-reactivo"
                >
                  {cierre.sucursalName} · {cierre.cajaName}
                </Link>
                {cierre.closingNote && (
                  <p className="pb-1 text-sm font-normal text-bata-suave">{cierre.closingNote}</p>
                )}
              </ListName>
              <ListCell label="Apertura">{formatDate(cierre.openedAt)}</ListCell>
              <ListCell label="Cierre">
                {formatDate(cierre.closedAt)}
                <span className="block text-sm text-bata-suave">{cierre.closedByName}</span>
              </ListCell>
              <ListCell label="Contado" isNumber>
                {formatARS(cierre.countedCashCents)}
              </ListCell>
              <ListCell label="Diferencia">
                <Difference counted={cierre.countedCashCents} expected={cierre.expectedCashCents} />
              </ListCell>
            </ListRow>
          ))}
        </ListTable>
      )}
      {cierres.hasNextPage && (
        <Button
          variant="secondary"
          disabled={cierres.isFetchingNextPage}
          onClick={() => void cierres.fetchNextPage()}
        >
          Ver más
        </Button>
      )}
    </section>
  );
}
