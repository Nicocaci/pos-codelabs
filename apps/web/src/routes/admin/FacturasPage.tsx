import { useCallback, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CLASE_COMPROBANTE_NAMES,
  ComercioSchema,
  ComprobanteRowSchema,
  VentaSchema,
  type ClaseComprobante,
  formatARS,
  type ComprobanteRow,
  type EstadoComprobante,
  type Venta,
} from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { useSession } from '../../auth/session';
import { CustomerFields } from '../../components/CustomerFields';
import { Button, Card, ErrorText, SelectField } from '../../components/ui';
import { getJson, postJson } from '../../lib/api';
import { NO_CUSTOMER, readCustomer, type CustomerInput } from '../../lib/customer';
import { useResumenFacturas } from '../../lib/facturacion';
import { formatDate } from '../../lib/forms';
import { Ticket, TicketPrinter } from '../../pos/TicketPrinter';

const PAGE_SIZE = 50;
const DAY_MS = 86_400_000;
/** ARCA admite la fecha original hasta 5 días después: se avisa antes. */
const WARNING_DAYS = 3;
/** La emisión sigue en el servidor: se le da un momento antes de volver a consultar. */
const REFRESH_DELAY_MS = 2000;

const STATUS_NAMES: Record<EstadoComprobante, string> = {
  PENDIENTE: 'Pendiente',
  AUTORIZADO: 'Autorizado',
  RECHAZADO: 'Rechazado por ARCA',
  CANCELADO: 'Cancelado: la venta se anuló antes de facturarla',
};

function useRetry(request: () => Promise<void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await request();
      await new Promise((resolve) => setTimeout(resolve, REFRESH_DELAY_MS));
      await queryClient.invalidateQueries({ queryKey: ['facturas'] });
    },
  });
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function Resumen() {
  const isOwner = useSession().user.role === 'DUENO';
  const resumen = useResumenFacturas();
  const retry = useRetry(() => postJson('/facturacion/reintentar', {}));
  if (!resumen.data) return <ErrorText error={resumen.error} />;
  const { pendingCount, oldestPendingAt, rejectedCount, problem } = resumen.data;
  if (pendingCount === 0 && rejectedCount === 0 && !problem) return null;
  const isOld =
    oldestPendingAt !== null &&
    resumen.dataUpdatedAt - Date.parse(oldestPendingAt) > WARNING_DAYS * DAY_MS;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          {problem && <p className="font-semibold text-alerta">{problem.message}</p>}
          {problem?.isBlocked && (
            <p className="text-sm">
              No se reintenta solo: hay que corregirlo primero.{' '}
              {isOwner ? (
                <Link to="/admin/facturacion/configuracion" className="underline">
                  Ir a la configuración
                </Link>
              ) : (
                'Avisale al dueño.'
              )}
            </p>
          )}
          {pendingCount > 0 && (
            <p>
              {plural(pendingCount, 'comprobante pendiente', 'comprobantes pendientes')}.
              {!problem?.isBlocked && ' Se reintenta solo.'}
            </p>
          )}
          {isOld && (
            <p className="text-alerta">
              Hay pendientes de más de {WARNING_DAYS} días. Pasados los 5 días ya no pueden llevar
              la fecha de la venta.
            </p>
          )}
          {rejectedCount > 0 && (
            <p>
              {plural(rejectedCount, 'comprobante rechazado', 'comprobantes rechazados')}. Revisá el
              motivo en la lista.
            </p>
          )}
        </div>
        {pendingCount > 0 && (
          <Button disabled={retry.isPending} onClick={() => retry.mutate()}>
            {retry.isPending ? 'Reintentando…' : 'Reintentar ahora'}
          </Button>
        )}
      </div>
      <ErrorText error={retry.error} />
    </Card>
  );
}

function FacturaRow({
  row,
  onPrint,
}: {
  row: ComprobanteRow;
  onPrint: (row: ComprobanteRow) => Promise<void>;
}) {
  const [customer, setCustomer] = useState<CustomerInput>(row.customer ?? NO_CUSTOMER);
  const print = useMutation({ mutationFn: () => onPrint(row) });
  const retry = useRetry(async () =>
    postJson(
      `/facturacion/comprobantes/${row.id}/reintentar`,
      row.customer ? { customer: readCustomer(customer) } : {},
    ),
  );
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {CLASE_COMPROBANTE_NAMES[row.kind]}{' '}
            {row.number && <span className="font-mono">{row.number}</span>}
            {row.isTest && <span className="text-alerta"> · Prueba</span>}
          </p>
          <p className="text-sm text-bata/70">
            {formatDate(row.createdAt)} · {row.sucursalName} · Venta N.º {row.ventaNumber}
          </p>
          <p className={`text-sm ${row.status === 'AUTORIZADO' ? 'text-bata/70' : 'text-alerta'}`}>
            {STATUS_NAMES[row.status]}
            {row.cae && (
              <>
                {' · CAE '}
                <span className="font-mono">{row.cae}</span>
              </>
            )}
          </p>
          {row.error && <p className="text-sm">{row.error}</p>}
        </div>
        <div className="flex items-center gap-4">
          <p className="font-mono text-lg">{formatARS(row.totalCents)}</p>
          {row.status === 'AUTORIZADO' && (
            <Button variant="secondary" disabled={print.isPending} onClick={() => print.mutate()}>
              Imprimir
            </Button>
          )}
        </div>
      </div>
      <ErrorText error={print.error} />
      {row.status === 'RECHAZADO' && (
        <div className="mt-4 max-w-md space-y-3">
          {row.customer && <CustomerFields value={customer} onChange={setCustomer} />}
          <ErrorText error={retry.error} />
          <Button variant="secondary" disabled={retry.isPending} onClick={() => retry.mutate()}>
            {retry.isPending ? 'Reintentando…' : 'Volver a intentar'}
          </Button>
        </div>
      )}
    </Card>
  );
}

export function FacturasPage() {
  const isOwner = useSession().user.role === 'DUENO';
  const [toPrint, setToPrint] = useState<{ venta: Venta; kind: ClaseComprobante } | null>(null);
  const endPrint = useCallback(() => setToPrint(null), []);
  const comercio = useQuery({
    queryKey: ['comercio'],
    queryFn: () => getJson('/comercio', ComercioSchema),
  });
  const print = async ({ ventaId, kind }: ComprobanteRow) => {
    const venta = await getJson(`/ventas/${ventaId}/ticket`, VentaSchema);
    setToPrint({ venta, kind });
  };
  const [filter, setFilter] = useState('TODOS');
  const facturas = useInfiniteQuery({
    queryKey: ['facturas', 'lista', filter],
    queryFn: ({ pageParam }) =>
      getJson(
        `/facturacion/comprobantes?filter=${filter}${pageParam && `&after=${pageParam}`}`,
        ComprobanteRowSchema.array(),
      ),
    initialPageParam: '',
    getNextPageParam: (page) => (page.length === PAGE_SIZE ? page.at(-1)?.id : undefined),
  });
  const items = facturas.data?.pages.flat() ?? [];
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-xl font-bold">Facturación</h2>
        {isOwner && (
          <Link
            to="/admin/facturacion/configuracion"
            className="flex min-h-12 items-center rounded-xl bg-probeta px-5 font-semibold"
          >
            Configuración
          </Link>
        )}
      </div>
      <Resumen />
      <div className="max-w-xs">
        <SelectField
          label="Mostrar"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="TODOS">Todos los comprobantes</option>
          <option value="SIN_EMITIR">Pendientes y rechazados</option>
        </SelectField>
      </div>
      <ErrorText error={facturas.error} />
      {facturas.isPending && <p>Cargando…</p>}
      {facturas.data && items.length === 0 && (
        <p className="text-bata/70">No hay comprobantes para mostrar.</p>
      )}
      {items.map((row) => (
        <FacturaRow key={row.id} row={row} onPrint={print} />
      ))}
      {facturas.hasNextPage && (
        <Button
          variant="secondary"
          disabled={facturas.isFetchingNextPage}
          onClick={() => void facturas.fetchNextPage()}
        >
          Ver más
        </Button>
      )}
      {toPrint && (
        <TicketPrinter widthMm={comercio.data?.ticketWidthMm ?? 80} onDone={endPrint}>
          <Ticket {...toPrint} />
        </TicketPrinter>
      )}
    </section>
  );
}
