import { dayOf, formatARS, type ReporteVentas as Reporte } from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { Block, NARROW, WIDE } from '../../components/Block';
import { DataTable } from '../../components/DataTable';
import { Empty, Pending } from '../../components/States';
import { FacturadasStat, Stat, Totals } from '../../components/Totals';
import { shortDay } from '../../lib/dates';
import { formatDay, plural } from '../../lib/forms';
import { medioName } from '../../lib/pagos';
import { useReporteVentas } from '../../lib/reportes';

const DAYS_IN_WEEK = 7;
const formatAverage = (cents: number | null) => (cents === null ? '—' : formatARS(cents));

function Resumen({ resumen, facturas }: Pick<Reporte, 'resumen' | 'facturas'>) {
  return (
    <div className="space-y-2">
      <Totals
        label="Resumen"
        mainLabel="Total vendido"
        mainValue={formatARS(resumen.totalCents)}
        mainDetail={
          <dd className="mt-1 text-bata-media">{plural(resumen.salesCount, 'venta', 'ventas')}</dd>
        }
      >
        <Stat label="Ticket promedio" value={formatAverage(resumen.averageCents)} />
        <Stat label="Descuentos" value={formatARS(resumen.discountCents)} />
        <Stat label="Anuladas" value={String(resumen.voidedCount)}>
          {resumen.voidedCount > 0 && (
            <dd className="font-mono text-bata-suave">{formatARS(resumen.voidedCents)}</dd>
          )}
        </Stat>
        <FacturadasStat facturas={facturas} />
      </Totals>
      {facturas.pendingCount + facturas.rejectedCount > 0 && (
        <Link
          to="/admin/facturacion"
          className="inline-flex min-h-11 items-center text-reactivo underline underline-offset-2 hover:text-exito-texto"
        >
          Ver en Facturación
        </Link>
      )}
    </div>
  );
}

/** Del día más nuevo al más viejo: en un período largo, lo reciente queda a la vista. */
function PorDia({ dias }: Pick<Reporte, 'dias'>) {
  const max = Math.max(1, ...dias.map(({ totalCents }) => totalCents));
  const today = dayOf(new Date());
  // En más de una semana el nombre del día se repite: hace falta la fecha.
  const nameOf = dias.length <= DAYS_IN_WEEK ? shortDay : formatDay;
  return (
    <Block title="Por día" className={WIDE}>
      <DataTable
        label="Ventas por día"
        columns={[
          { label: 'Día' },
          { label: 'Comparación', isChart: true },
          { label: 'Ventas', isNumber: true },
          { label: 'Total', isNumber: true },
        ]}
        rows={dias.toReversed().map(({ day, salesCount, totalCents }) => ({
          key: day,
          cells: [
            <span className="whitespace-nowrap text-bata-media">{nameOf(day)}</span>,
            // El importe está en la misma fila: la barra es solo visual.
            <div aria-hidden className="h-5 w-full min-w-10">
              <div
                className={`h-full min-w-0.5 rounded-r-md ${day === today ? 'bg-reactivo' : 'bg-barra'}`}
                style={{ width: `${(totalCents / max) * 100}%` }}
              />
            </div>,
            <span className="text-bata-suave">{salesCount}</span>,
            formatARS(totalCents),
          ],
        }))}
      />
    </Block>
  );
}

export function ReporteVentas({ query }: { query: string }) {
  const reporte = useReporteVentas(query);
  if (!reporte.data) return <Pending error={reporte.error} />;
  const { resumen, facturas, dias, medios, cajeros } = reporte.data;
  if (resumen.salesCount === 0 && resumen.voidedCount === 0) {
    return <Empty>No hubo ventas en este período.</Empty>;
  }
  return (
    <>
      <Resumen resumen={resumen} facturas={facturas} />
      <div className="flex flex-wrap items-start gap-6">
        {dias.length > 1 && <PorDia dias={dias} />}
        {medios.length > 0 && (
          <Block title="Por medio de pago" className={NARROW}>
            <DataTable
              label="Ventas por medio de pago"
              columns={[{ label: 'Medio' }, { label: 'Total', isNumber: true }]}
              rows={medios.map((medio) => ({
                key: medioName(medio),
                cells: [medioName(medio), formatARS(medio.totalCents)],
              }))}
            />
          </Block>
        )}
      </div>
      <Block title="Por cajero">
        <DataTable
          isStacked
          label="Ventas por cajero"
          columns={[
            { label: 'Cajero' },
            { label: 'Ventas', isNumber: true },
            { label: 'Ticket promedio', isNumber: true },
            { label: 'Anuladas', isNumber: true },
            { label: 'Total', isNumber: true },
          ]}
          rows={cajeros.map((cajero) => ({
            key: cajero.usuarioId,
            cells: [
              cajero.name,
              cajero.salesCount,
              formatAverage(cajero.averageCents),
              cajero.voidedCount,
              formatARS(cajero.totalCents),
            ],
          }))}
        />
      </Block>
    </>
  );
}
