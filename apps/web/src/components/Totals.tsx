import type { ReactNode } from 'react';
import type { ReporteVentas } from '@codelabs-pos/shared';
import { plural } from '../lib/forms';

/** Franja de totales: el principal destacado y los demás al lado, o abajo si no entran. */
export function Totals({
  label,
  mainLabel,
  mainValue,
  mainDetail,
  children,
}: {
  label: string;
  mainLabel: string;
  mainValue: string;
  mainDetail: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="@container">
      <dl
        aria-label={label}
        className="flex flex-wrap overflow-hidden rounded-2xl bg-panel text-sm"
      >
        <div className="grow-2 basis-full bg-panel-alto p-(--aire-bloque) text-cuerpo @min-[48rem]:basis-75">
          <dt className="text-bata-media">{mainLabel}</dt>
          <dd className="font-mono text-[clamp(1.75rem,9vw,2.625rem)] leading-tight font-bold tracking-[-0.03em] whitespace-nowrap">
            {mainValue}
          </dd>
          {mainDetail}
        </div>
        {children}
      </dl>
    </div>
  );
}

export function Stat({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex-[1_1_9.5rem] p-(--aire-bloque)">
      <dt className="text-bata-suave">{label}</dt>
      <dd className="font-mono text-[1.625rem] leading-relaxed font-medium whitespace-nowrap">
        {value}
      </dd>
      {children}
    </div>
  );
}

/** Estado de la factura de cada venta. Lo que está en cero no se nombra. */
export function FacturadasStat({ facturas }: Pick<ReporteVentas, 'facturas'>) {
  const { authorizedCount, rejectedCount, pendingCount, testCount, noneCount } = facturas;
  const details = [
    pendingCount > 0 && plural(pendingCount, 'pendiente', 'pendientes'),
    testCount > 0 && `${testCount} de prueba`,
    noneCount > 0 && `${noneCount} sin factura`,
  ].filter((detail) => detail !== false);
  return (
    <Stat label="Facturadas" value={String(authorizedCount)}>
      {rejectedCount > 0 && (
        <dd className="text-alerta">{plural(rejectedCount, 'rechazada', 'rechazadas')}</dd>
      )}
      {details.map((detail) => (
        <dd key={detail} className="text-bata-suave">
          {detail}
        </dd>
      ))}
    </Stat>
  );
}
