import { useState } from 'react';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import {
  formatARS,
  MEDIO_PAGO_NAMES,
  VentaSchema,
  VentaSummarySchema,
  type Venta,
  type VentaSummary,
} from '@codelabs-pos/shared';
import { useSession } from '../auth/session';
import { Button, ErrorText, Field } from '../components/ui';
import { getJson, sendJson } from '../lib/api';
import { formatDate, readForm } from '../lib/forms';

const PAGE_SIZE = 50;
const DEVOLUCION_TEXTS = {
  PENDIENTE: 'Devolución del QR pedida. Se confirma sola.',
  HECHA: 'El pago con QR se devolvió.',
  FALLIDA: 'No se pudo devolver el pago con QR. Resolvelo en el panel, en Mercado Pago.',
};
const QR_NAMES = { CONFIRMADO: 'QR confirmado', MANUAL: 'QR manual' };

function VentaRow({
  venta,
  onPrint,
  onVoided,
}: {
  venta: VentaSummary;
  onPrint: (venta: Venta) => void;
  onVoided: () => void;
}) {
  const canVoid = useSession().user.role !== 'CAJERO' && !venta.voided;
  const [isVoiding, setIsVoiding] = useState(false);
  const print = useMutation({
    mutationFn: () => getJson(`/ventas/${venta.id}`, VentaSchema),
    onSuccess: onPrint,
  });
  const voidVenta = useMutation({
    mutationFn: (reason: string) =>
      sendJson('POST', `/ventas/${venta.id}/anular`, { reason }, VentaSchema),
    onSuccess: () => {
      setIsVoiding(false);
      onVoided();
    },
  });

  return (
    <li className="p-4 lg:px-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-semibold">
            Venta N.º {venta.number}{' '}
            <span className={`font-mono ${venta.voided ? 'line-through' : ''}`}>
              {formatARS(venta.totalCents)}
            </span>
          </p>
          <p className="text-sm text-bata-suave">
            {formatDate(venta.createdAt)} · {venta.userName} ·{' '}
            {venta.payments
              .map(({ method }) =>
                method === 'QR' && venta.qr ? QR_NAMES[venta.qr] : MEDIO_PAGO_NAMES[method],
              )
              .join(' + ')}
          </p>
          {venta.voided && (
            <p className="text-sm text-alerta">
              Anulada por {venta.voided.userName}: {venta.voided.reason}
            </p>
          )}
          {venta.devolucion && (
            <p className={`text-sm ${venta.devolucion.status === 'HECHA' ? '' : 'text-alerta'}`}>
              {DEVOLUCION_TEXTS[venta.devolucion.status]} {venta.devolucion.error}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={print.isPending} onClick={() => print.mutate()}>
            Imprimir
          </Button>
          {canVoid && !isVoiding && (
            <Button variant="warning" onClick={() => setIsVoiding(true)}>
              Anular
            </Button>
          )}
        </div>
      </div>
      <ErrorText error={print.error} />
      {isVoiding && (
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => voidVenta.mutate(readForm(event)('reason'))}
        >
          <Field label="Motivo de la anulación" name="reason" maxLength={160} required autoFocus />
          {venta.qr === 'CONFIRMADO' && (
            <p className="text-sm text-alerta">
              El pago con QR se le devuelve al cliente por Mercado Pago.
            </p>
          )}
          <ErrorText error={voidVenta.error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="warning" disabled={voidVenta.isPending}>
              Anular la venta {venta.number}
            </Button>
            <Button variant="secondary" onClick={() => setIsVoiding(false)}>
              Volver
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

/** Ventas del turno abierto: reimprimir y, si es encargado o dueño, anular. */
export function VentasTurno({
  onPrint,
  onVoided,
}: {
  onPrint: (venta: Venta) => void;
  onVoided: () => void;
}) {
  const isCashier = useSession().user.role === 'CAJERO';
  const ventas = useInfiniteQuery({
    queryKey: ['pos', 'ventas'],
    queryFn: ({ pageParam }) =>
      getJson(`/ventas${pageParam ? `?before=${pageParam}` : ''}`, VentaSummarySchema.array()),
    initialPageParam: 0,
    getNextPageParam: (page) => (page.length === PAGE_SIZE ? page.at(-1)?.number : undefined),
    // La devolución se confirma en unos segundos.
    refetchInterval: ({ state }) =>
      state.data?.pages.flat().some(({ devolucion }) => devolucion?.status === 'PENDIENTE')
        ? 3000
        : false,
  });
  const items = ventas.data?.pages.flat() ?? [];

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Ventas de este turno</h2>
      {isCashier && (
        <p className="text-sm text-bata-suave">
          Para anular una venta, un encargado tiene que entrar con su PIN en «Cambiar cajero».
        </p>
      )}
      {ventas.isPending && <p className="text-bata-suave">Cargando…</p>}
      <ErrorText error={ventas.error} />
      {ventas.data && items.length === 0 && (
        <p className="text-bata-suave">Todavía no hay ventas en este turno.</p>
      )}
      {items.length > 0 && (
        <ul className="divide-y divide-linea rounded-2xl bg-panel">
          {items.map((venta) => (
            <VentaRow key={venta.id} venta={venta} onPrint={onPrint} onVoided={onVoided} />
          ))}
        </ul>
      )}
      {ventas.hasNextPage && (
        <Button
          variant="secondary"
          disabled={ventas.isFetchingNextPage}
          onClick={() => void ventas.fetchNextPage()}
        >
          Ver más
        </Button>
      )}
    </section>
  );
}
