import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { CajaSchema, CierreSchema } from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { useSession } from '../../auth/session';
import { PageHeader } from '../../components/PageHeader';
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
    <section className="space-y-4">
      <PageHeader title="Cierres de caja" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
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
            value={filters.sucursalId}
            onChange={(event) => set({ sucursalId: event.target.value, cajaId: '' })}
          >
            <option value="">Todas</option>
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
            value={filters.cajaId}
            onChange={(event) => set({ cajaId: event.target.value })}
          >
            <option value="">Todas</option>
            {visibleCajas?.map((caja) => (
              <option key={caja.id} value={caja.id}>
                {sucursalId ? caja.name : `${caja.sucursal.name} · ${caja.name}`}
              </option>
            ))}
          </SelectField>
        )}
      </div>
      <ErrorText error={cierres.error ?? cajas.error} />
      {cierres.isPending && <p>Cargando…</p>}
      {cierres.data && items.length === 0 && (
        <p className="text-bata/70">No hay cierres para mostrar.</p>
      )}
      <ul className="space-y-3">
        {items.map((cierre) => (
          <li key={cierre.id}>
            <Link
              to={`/admin/cierres/${cierre.id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-probeta/40 p-5 ring-1 ring-probeta hover:bg-probeta/70"
            >
              <span>
                <span className="block font-semibold">
                  {cierre.sucursalName} · {cierre.cajaName}
                </span>
                <span className="block text-sm text-bata/70">
                  {formatDate(cierre.openedAt)} a {formatDate(cierre.closedAt)} · Cerró{' '}
                  {cierre.closedByName}
                </span>
                {cierre.closingNote && <span className="block text-sm">{cierre.closingNote}</span>}
              </span>
              <Difference counted={cierre.countedCashCents} expected={cierre.expectedCashCents} />
            </Link>
          </li>
        ))}
      </ul>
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
