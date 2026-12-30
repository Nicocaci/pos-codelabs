import { useCallback, useState, type ComponentProps } from 'react';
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
import { Pending } from '../../components/Block';
import { CustomerFields } from '../../components/CustomerFields';
import { ListActions, ListCell, ListName, ListRow, ListTable } from '../../components/ListTable';
import { PageHeader } from '../../components/PageHeader';
import { Badge, Button, ErrorText, LinkButton, SelectField, Warning } from '../../components/ui';
import { getJson, postJson } from '../../lib/api';
import { NO_CUSTOMER, readCustomer, type CustomerInput } from '../../lib/customer';
import { useResumenFacturas } from '../../lib/facturacion';
import { formatDate, plural } from '../../lib/forms';
import { Ticket, TicketPrinter } from '../../pos/TicketPrinter';

const PAGE_SIZE = 50;
const DAY_MS = 86_400_000;
/** ARCA admite la fecha original hasta 5 días después: se avisa antes. */
const WARNING_DAYS = 3;
/** La emisión sigue en el servidor: se le da un momento antes de volver a consultar. */
const REFRESH_DELAY_MS = 2000;

const STATUSES: Record<
  EstadoComprobante,
  { name: string; tone: ComponentProps<typeof Badge>['tone']; detail?: string }
> = {
  PENDIENTE: { name: 'Pendiente', tone: 'warning' },
  AUTORIZADO: { name: 'Autorizado', tone: 'success' },
  RECHAZADO: { name: 'Rechazado por ARCA', tone: 'warning' },
  CANCELADO: {
    name: 'Cancelado',
    tone: 'neutral',
    detail: 'La venta se anuló antes de facturarla',
  },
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
    <Warning>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          {problem && <p className="font-semibold text-alerta">{problem.message}</p>}
          {problem?.isBlocked && (
            <p className="text-sm">
              No se reintenta solo: hay que corregirlo primero.{' '}
              {isOwner ? (
                <Link
                  to="/admin/facturacion/configuracion"
                  className="inline-flex min-h-11 items-center font-semibold text-alerta underline underline-offset-2"
                >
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
          <Button variant="secondary" disabled={retry.isPending} onClick={() => retry.mutate()}>
            {retry.isPending ? 'Reintentando…' : 'Reintentar ahora'}
          </Button>
        )}
      </div>
      <ErrorText error={retry.error} />
    </Warning>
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
  const { name, tone, detail } = STATUSES[row.status];
  const hasBelow = Boolean(row.error ?? print.error) || row.status === 'RECHAZADO';
  return (
    <ListRow
      below={
        hasBelow && (
          <div className="max-w-md space-y-3">
            {row.error && <p className="text-sm text-aviso-texto">{row.error}</p>}
            <ErrorText error={print.error} />
            {row.status === 'RECHAZADO' && (
              <>
                {row.customer && <CustomerFields value={customer} onChange={setCustomer} />}
                <ErrorText error={retry.error} />
                <Button
                  variant="secondary"
                  disabled={retry.isPending}
                  onClick={() => retry.mutate()}
                >
                  {retry.isPending ? 'Reintentando…' : 'Volver a intentar'}
                </Button>
              </>
            )}
          </div>
        )
      }
    >
      <ListName>
        {CLASE_COMPROBANTE_NAMES[row.kind]}
        {row.isTest && <span className="text-alerta"> · Prueba</span>}
        {row.number && <span className="block font-mono text-sm font-normal">{row.number}</span>}
      </ListName>
      <ListCell label="Venta">
        N.º {row.ventaNumber}
        <span className="block text-sm text-bata-suave">
          {formatDate(row.createdAt)} · {row.sucursalName}
        </span>
      </ListCell>
      <ListCell label="Estado">
        <Badge tone={tone}>{name}</Badge>
        {detail && <span className="block text-sm text-bata-suave">{detail}</span>}
        {row.cae && (
          <span className="mt-1 block font-mono text-xs text-bata-suave">CAE {row.cae}</span>
        )}
      </ListCell>
      <ListCell label="Total" isNumber>
        {formatARS(row.totalCents)}
      </ListCell>
      <ListActions>
        {row.status === 'AUTORIZADO' && (
          <Button variant="secondary" disabled={print.isPending} onClick={() => print.mutate()}>
            Imprimir
          </Button>
        )}
      </ListActions>
    </ListRow>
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
    <section className="space-y-5">
      <PageHeader title="Facturación">
        {isOwner && (
          <LinkButton variant="secondary" to="/admin/facturacion/configuracion">
            Configuración
          </LinkButton>
        )}
      </PageHeader>
      <Resumen />
      <div className="max-w-xs">
        <SelectField
          label="Mostrar"
          isLabelHidden
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="TODOS">Todos los comprobantes</option>
          <option value="SIN_EMITIR">Pendientes y rechazados</option>
        </SelectField>
      </div>
      {facturas.data ? <ErrorText error={facturas.error} /> : <Pending error={facturas.error} />}
      {facturas.data && items.length === 0 && (
        <p className="text-bata-suave">No hay comprobantes para mostrar.</p>
      )}
      {items.length > 0 && (
        <ListTable
          label="Comprobantes"
          columns={[
            { label: 'Comprobante' },
            { label: 'Venta' },
            { label: 'Estado' },
            { label: 'Total', isNumber: true },
            { label: 'Acciones', isActions: true },
          ]}
        >
          {items.map((row) => (
            <FacturaRow key={row.id} row={row} onPrint={print} />
          ))}
        </ListTable>
      )}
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
