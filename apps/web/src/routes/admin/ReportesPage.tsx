import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ReporteQuerySchema, SucursalSchema } from '@codelabs-pos/shared';
import { useSession } from '../../auth/session';
import { PageHeader } from '../../components/PageHeader';
import { ErrorText, Field, SelectField } from '../../components/ui';
import { getJson } from '../../lib/api';
import { PERIOD_NAMES, periodDays, type Period } from '../../lib/periods';
import { ReporteProductos } from './ReporteProductos';
import { ReporteVentas } from './ReporteVentas';
import { StockNegativo } from './StockNegativo';

export function ReportesPage() {
  const { canChangeSucursal } = useSession();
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

  return (
    <section className="space-y-6">
      <div className="space-y-4">
        <PageHeader title="Reportes" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <SelectField
            label="Período"
            value={period}
            onChange={(event) => changePeriod(event.target.value as Period)}
          >
            {Object.entries(PERIOD_NAMES).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </SelectField>
          {period === 'FECHAS' && (
            <>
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
            </>
          )}
          {(sucursales.data?.length ?? 0) > 1 && (
            <SelectField
              label="Sucursal"
              value={sucursalId}
              onChange={(event) => setSucursalId(event.target.value)}
            >
              <option value="">Todas</option>
              {sucursales.data?.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
          )}
        </div>
        <p className="text-sm text-bata/70">
          Cada venta cuenta en el día en que se cobró. Los cierres cuentan en el día en que cerró la
          caja: si un turno pasa la medianoche, los totales no van a coincidir.
        </p>
        <ErrorText error={sucursales.error} />
      </div>
      {checked.success ? (
        <>
          <ReporteVentas query={query} />
          <ReporteProductos key={query} query={query} />
        </>
      ) : (
        <p role="alert" className="text-alerta">
          {custom.from && custom.to
            ? checked.error.issues[0]?.message
            : 'Elegí las dos fechas del período.'}
        </p>
      )}
      <StockNegativo key={sucursalId} query={new URLSearchParams(filter).toString()} />
    </section>
  );
}
