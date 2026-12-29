import { useQuery } from '@tanstack/react-query';
import {
  formatARS,
  MEDIO_PAGO_NAMES,
  ReporteVentasSchema,
  type ReporteVentas as Reporte,
} from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { DataTable } from '../../components/DataTable';
import { Card, ErrorText } from '../../components/ui';
import { getJson } from '../../lib/api';
import { formatDay } from '../../lib/forms';

const QR_NAMES = { CONFIRMADO: 'QR confirmado', MANUAL: 'QR manual' };
const formatAverage = (cents: number | null) => (cents === null ? '—' : formatARS(cents));

/** Columnas con lugar para el total de un año sin cortarlo en dos renglones. */
const statsGrid = 'grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-4';

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div>
      <dt className="text-sm text-bata/70">{label}</dt>
      <dd className="font-mono text-lg whitespace-nowrap">{value}</dd>
      {detail && <dd className="font-mono text-sm text-bata/70">{detail}</dd>}
    </div>
  );
}

function Resumen({ resumen, facturas }: Pick<Reporte, 'resumen' | 'facturas'>) {
  return (
    <Card>
      <dl className={statsGrid} aria-label="Resumen">
        <Stat label="Total vendido" value={formatARS(resumen.totalCents)} />
        <Stat label="Ventas" value={String(resumen.salesCount)} />
        <Stat label="Ticket promedio" value={formatAverage(resumen.averageCents)} />
        <Stat label="Descuentos" value={formatARS(resumen.discountCents)} />
        <Stat
          label="Anuladas"
          value={String(resumen.voidedCount)}
          detail={resumen.voidedCount > 0 ? formatARS(resumen.voidedCents) : undefined}
        />
      </dl>
      <dl
        className={`mt-5 border-t border-probeta pt-5 ${statsGrid}`}
        aria-label="Facturación de las ventas"
      >
        <Stat
          label="Facturadas"
          value={String(facturas.authorizedCount)}
          detail={facturas.testCount > 0 ? `${facturas.testCount} de prueba` : undefined}
        />
        <Stat label="Factura pendiente" value={String(facturas.pendingCount)} />
        <Stat label="Factura rechazada" value={String(facturas.rejectedCount)} />
        {facturas.noneCount > 0 && <Stat label="Sin factura" value={String(facturas.noneCount)} />}
      </dl>
      {facturas.pendingCount + facturas.rejectedCount > 0 && (
        <Link to="/admin/facturacion" className="mt-4 inline-block py-2 text-sm underline">
          Ver en Facturación
        </Link>
      )}
    </Card>
  );
}

/** Del día más nuevo al más viejo: en un período largo, lo reciente queda a la vista. */
function PorDia({ dias }: Pick<Reporte, 'dias'>) {
  const max = Math.max(1, ...dias.map(({ totalCents }) => totalCents));
  return (
    <div className="space-y-3">
      <h3 className="text-lg font-bold">Por día</h3>
      <DataTable
        label="Ventas por día"
        columns={[
          { label: 'Día' },
          { label: 'Comparación' },
          { label: 'Ventas', isNumber: true },
          { label: 'Total', isNumber: true },
        ]}
        rows={dias.toReversed().map(({ day, salesCount, totalCents }) => ({
          key: day,
          cells: [
            <span className="font-mono">{formatDay(day)}</span>,
            // El importe está en la misma fila: la barra es solo visual.
            <div aria-hidden className="h-3 w-full min-w-24 border-l border-bata/40">
              <div
                className="h-full rounded-r bg-reactivo"
                style={{ width: `${(totalCents / max) * 100}%` }}
              />
            </div>,
            salesCount,
            formatARS(totalCents),
          ],
        }))}
      />
    </div>
  );
}

export function ReporteVentas({ query }: { query: string }) {
  const reporte = useQuery({
    queryKey: ['reportes', 'ventas', query],
    queryFn: () => getJson(`/reportes/ventas?${query}`, ReporteVentasSchema),
  });
  if (reporte.error) return <ErrorText error={reporte.error} />;
  if (!reporte.data) return <p>Cargando…</p>;
  const { resumen, facturas, dias, medios, cajeros } = reporte.data;
  if (resumen.salesCount === 0 && resumen.voidedCount === 0) {
    return <p className="text-bata/70">No hubo ventas en este período.</p>;
  }
  return (
    <>
      <Resumen resumen={resumen} facturas={facturas} />
      {dias.length > 1 && <PorDia dias={dias} />}
      {medios.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-lg font-bold">Por medio de pago</h3>
          <DataTable
            label="Ventas por medio de pago"
            columns={[{ label: 'Medio' }, { label: 'Total', isNumber: true }]}
            rows={medios.map(({ method, qr, totalCents }) => ({
              key: `${method}-${qr}`,
              cells: [qr ? QR_NAMES[qr] : MEDIO_PAGO_NAMES[method], formatARS(totalCents)],
            }))}
          />
        </div>
      )}
      <div className="space-y-3">
        <h3 className="text-lg font-bold">Por cajero</h3>
        <DataTable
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
      </div>
    </>
  );
}
