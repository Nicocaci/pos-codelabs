import { useCallback, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CierreDetailSchema, ComercioSchema, formatARS } from '@codelabs-pos/shared';
import { Link, useParams } from 'react-router';
import { Button, Card, ErrorText } from '../../components/ui';
import { getJson } from '../../lib/api';
import { formatDate } from '../../lib/forms';
import { MovementInfo } from '../../pos/Movimientos';
import { TicketCierre } from '../../pos/TicketCaja';
import { TicketPrinter } from '../../pos/TicketPrinter';
import { countLines } from '../../pos/turno-text';
import { Difference, TurnoResumen } from '../../pos/TurnoResumen';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <h3 className="mb-3 text-lg font-bold">{title}</h3>
      <div className="space-y-4">{children}</div>
    </Card>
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

  return (
    <section className="space-y-4">
      <Link to="/admin/cierres" className="inline-flex min-h-12 items-center underline">
        Volver a los cierres
      </Link>
      {cierre.isPending && <p>Cargando…</p>}
      <ErrorText error={cierre.error ?? comercio.error} />
      {turno && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-xl font-bold">
              {turno.sucursalName} · {turno.cajaName}
            </h2>
            <Button disabled={!comercio.data} onClick={() => setIsPrinting(true)}>
              Imprimir cierre
            </Button>
          </div>
          <Card>
            <TurnoResumen turno={turno} />
          </Card>
          {turno.arqueos.length > 0 && (
            <Section title="Arqueos">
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
                  <p className="text-sm text-bata/70">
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
            </Section>
          )}
          {turno.movements.length > 0 && (
            <Section title="Ingresos y retiros">
              {turno.movements.map((movement) => (
                <MovementInfo key={movement.id} movement={movement} />
              ))}
            </Section>
          )}
          {turno.voidedSales.length > 0 && (
            <Section title="Ventas anuladas">
              {turno.voidedSales.map((venta) => (
                <div key={venta.id}>
                  <p className="font-semibold">
                    Venta N.º {venta.number}{' '}
                    <span className="font-mono">{formatARS(venta.totalCents)}</span>
                  </p>
                  <p className="text-sm text-bata/70">
                    {formatDate(venta.createdAt)} · {venta.userName}
                  </p>
                  <p className="text-sm text-alerta">
                    Anulada por {venta.voided?.userName}: {venta.voided?.reason}
                  </p>
                </div>
              ))}
            </Section>
          )}
          {isPrinting && comercio.data && (
            <TicketPrinter widthMm={comercio.data.ticketWidthMm} onDone={endPrint}>
              <TicketCierre turno={turno} />
            </TicketPrinter>
          )}
        </>
      )}
    </section>
  );
}
