import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CierreDetailSchema,
  ComercioSchema,
  formatARS,
  type CierreDetail,
} from '@codelabs-pos/shared';
import { useParams } from 'react-router';
import { Block, NARROW, WIDE } from '../../components/Block';
import { PageHeader } from '../../components/PageHeader';
import { Pending } from '../../components/States';
import { Stat, Totals } from '../../components/Totals';
import { Button, ErrorText } from '../../components/ui';
import { getJson } from '../../lib/api';
import { formatDate, plural } from '../../lib/forms';
import { MovementInfo } from '../../pos/Movimientos';
import { TicketCierre } from '../../pos/TicketCaja';
import { TicketPrinter } from '../../pos/TicketPrinter';
import { countLines } from '../../pos/turno-text';
import { Difference, TurnoResumen } from '../../pos/TurnoResumen';

function Totales({ turno }: { turno: CierreDetail }) {
  const { countedCashCents: counted, expectedCashCents: expected } = turno;
  if (counted === null || expected === null) return null;
  return (
    <Totals
      label="Resultado del cierre"
      mainLabel="Efectivo contado"
      mainValue={formatARS(counted)}
      mainDetail={
        <dd className="mt-1">
          <Difference counted={counted} expected={expected} />
        </dd>
      }
    >
      <Stat label="Esperado en el cajón" value={formatARS(expected)} />
      <Stat label="Ventas" value={String(turno.salesCount)}>
        {turno.voidedCount > 0 && (
          <dd className="text-bata-suave">{plural(turno.voidedCount, 'anulada', 'anuladas')}</dd>
        )}
      </Stat>
    </Totals>
  );
}

export function CierrePage() {
  const { id = '' } = useParams();
  const [isPrinting, setIsPrinting] = useState(false);
  const endPrint = useCallback(() => setIsPrinting(false), []);
  const cierre = useQuery({
    queryKey: ['cierre', id],
    queryFn: () => getJson(`/cierres/${id}`, CierreDetailSchema),
  });
  const comercio = useQuery({
    queryKey: ['comercio'],
    queryFn: () => getJson('/comercio', ComercioSchema),
  });
  const turno = cierre.data;
  const hasDetails =
    turno && turno.arqueos.length + turno.movements.length + turno.voidedSales.length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={turno ? `${turno.sucursalName} · ${turno.cajaName}` : 'Cierre de caja'}
        back={{ to: '/admin/cierres', label: 'Volver a los cierres' }}
      >
        {turno && (
          <Button disabled={!comercio.data} onClick={() => setIsPrinting(true)}>
            Imprimir cierre
          </Button>
        )}
      </PageHeader>
      {!turno && <Pending error={cierre.error} />}
      <ErrorText error={comercio.error} />
      {turno && (
        <>
          <Totales turno={turno} />
          <div className="flex flex-wrap items-start gap-6">
            <Block title="Resumen del turno" className={WIDE}>
              <TurnoResumen turno={turno} />
            </Block>
            {hasDetails && (
              <div className={`min-w-0 space-y-6 ${NARROW}`}>
                {turno.arqueos.length > 0 && (
                  <Block title="Arqueos">
                    {turno.arqueos.map((arqueo) => (
                      <div key={arqueo.id}>
                        <p className="font-semibold">
                          {arqueo.type === 'CIERRE' ? 'Al cerrar' : 'Parcial'}:{' '}
                          <span className="font-mono">{formatARS(arqueo.countedCashCents)}</span>
                          {arqueo.expectedCashCents !== null && (
                            <>
                              {' · '}
                              <Difference
                                counted={arqueo.countedCashCents}
                                expected={arqueo.expectedCashCents}
                              />
                            </>
                          )}
                        </p>
                        <p className="text-sm text-bata-suave">
                          {formatDate(arqueo.createdAt)} · {arqueo.userName}
                        </p>
                        <p className="font-mono text-sm">
                          {countLines(arqueo)
                            .map(({ label, cents }) =>
                              label.startsWith('Monedas') ? `${label} ${formatARS(cents)}` : label,
                            )
                            .join(' · ')}
                        </p>
                      </div>
                    ))}
                  </Block>
                )}
                {turno.movements.length > 0 && (
                  <Block title="Ingresos y retiros">
                    {turno.movements.map((movement) => (
                      <MovementInfo key={movement.id} movement={movement} />
                    ))}
                  </Block>
                )}
                {turno.voidedSales.length > 0 && (
                  <Block title="Ventas anuladas">
                    {turno.voidedSales.map((venta) => (
                      <div key={venta.id}>
                        <p className="font-semibold">
                          Venta N.º {venta.number}{' '}
                          <span className="font-mono">{formatARS(venta.totalCents)}</span>
                        </p>
                        <p className="text-sm text-bata-suave">
                          {formatDate(venta.createdAt)} · {venta.userName}
                        </p>
                        <p className="text-sm text-alerta">
                          Anulada por {venta.voided?.userName}: {venta.voided?.reason}
                        </p>
                      </div>
                    ))}
                  </Block>
                )}
              </div>
            )}
          </div>
          {isPrinting && comercio.data && (
            <TicketPrinter widthMm={comercio.data.ticketWidthMm} onDone={endPrint}>
              <TicketCierre turno={turno} />
            </TicketPrinter>
          )}
        </>
      )}
    </div>
  );
}
