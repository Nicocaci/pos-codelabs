import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { dayOf, ReporteQuerySchema, SucursalSchema } from '@codelabs-pos/shared';
import { useSearchParams } from 'react-router';
import { useSession } from '../../auth/session';
import { PageHeader } from '../../components/PageHeader';
import { Tabs } from '../../components/Tabs';
import { ErrorText, Field, SelectField } from '../../components/ui';
import { getJson } from '../../lib/api';
import { periodText } from '../../lib/dates';
import { PERIOD_NAMES, periodDays, type Period } from '../../lib/periods';
import { useStockNegativo } from '../../lib/reportes';
import { ReporteProductos } from './ReporteProductos';
import { ReporteVentas } from './ReporteVentas';
import { StockNegativo } from './StockNegativo';

const PERIODS = Object.entries(PERIOD_NAMES) as [Period, string][];
type Tab = 'ventas' | 'productos' | 'stock-negativo';
const isTab = (value: string | null): value is Tab =>
  value === 'ventas' || value === 'productos' || value === 'stock-negativo';

export function ReportesPage() {
  const { canChangeSucursal } = useSession();
  // La pestaña va en la dirección, para poder enlazarla desde Inicio.
  const [params, setParams] = useSearchParams();
  const requested = params.get('ver');
  const tab: Tab = isTab(requested) ? requested : 'ventas';
  const [period, setPeriod] = useState<Period>('HOY');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [sucursalId, setSucursalId] = useState('');
  const sucursales = useQuery({
    queryKey: ['sucursales'],
    queryFn: () => getJson('/sucursales', SucursalSchema.array()),
    // Con sucursal asignada solo se ve esa: no hay nada para elegir.
    enabled: canChangeSucursal,
  });

  const changePeriod = (next: Period) => {
    // Se arranca desde las fechas que ya se estaban viendo.
    if (next === 'FECHAS' && period !== 'FECHAS') setCustom(periodDays(period));
    setPeriod(next);
  };
  const days = period === 'FECHAS' ? custom : periodDays(period);
  const checked = ReporteQuerySchema.safeParse(days);
  const filter: Record<string, string> = sucursalId ? { sucursalId } : {};
  const query = new URLSearchParams({ ...days, ...filter }).toString();
  const stockQuery = new URLSearchParams(filter).toString();
  const negatives = useStockNegativo(stockQuery).data?.total ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reportes"
        detail={checked.success && periodText(days.from, days.to, dayOf(new Date()))}
      >
        <div role="group" aria-label="Período" className="flex flex-wrap rounded-xl bg-panel p-1">
          {PERIODS.map(([value, name]) => (
            <button
              key={value}
              type="button"
              aria-pressed={period === value}
              className={`min-h-11 rounded-lg px-3.5 font-semibold ${period === value ? 'bg-probeta' : 'text-bata-suave hover:text-bata'}`}
              onClick={() => changePeriod(value)}
            >
              {name}
            </button>
          ))}
        </div>
        {(sucursales.data?.length ?? 0) > 1 && (
          <SelectField
            label="Sucursal"
            isLabelHidden
            value={sucursalId}
            onChange={(event) => setSucursalId(event.target.value)}
          >
            <option value="">Todas las sucursales</option>
            {sucursales.data?.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </SelectField>
        )}
      </PageHeader>
      {period === 'FECHAS' && (
        <div className="grid max-w-md grid-cols-2 gap-3">
          <Field
            label="Desde"
            type="date"
            value={custom.from}
            onChange={(event) => setCustom({ ...custom, from: event.target.value })}
          />
          <Field
            label="Hasta"
            type="date"
            value={custom.to}
            onChange={(event) => setCustom({ ...custom, to: event.target.value })}
          />
        </div>
      )}
      <ErrorText error={sucursales.error} />
      <Tabs
        label="Tipo de reporte"
        value={tab}
        onChange={(ver) => setParams({ ver }, { replace: true })}
        tabs={[
          { value: 'ventas', label: 'Ventas' },
          { value: 'productos', label: 'Productos' },
          {
            value: 'stock-negativo',
            label: negatives > 0 ? `Stock negativo (${negatives})` : 'Stock negativo',
          },
        ]}
      >
        {tab === 'stock-negativo' ? (
          <StockNegativo key={sucursalId} query={stockQuery} />
        ) : !checked.success ? (
          <p role="alert" className="text-alerta">
            {custom.from && custom.to
              ? checked.error.issues[0]?.message
              : 'Elegí las dos fechas del período.'}
          </p>
        ) : (
          <>
            {tab === 'ventas' ? (
              <ReporteVentas query={query} />
            ) : (
              <ReporteProductos key={query} query={query} />
            )}
            <p className="text-sm text-bata-suave">
              Cada venta cuenta en el día en que se cobró. Los cierres cuentan en el día en que
              cerró la caja: si un turno pasa la medianoche, los totales no van a coincidir.
            </p>
          </>
        )}
      </Tabs>
    </div>
  );
}
