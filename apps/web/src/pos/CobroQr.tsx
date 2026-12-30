import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CobroQrSchema, type CobroQr as Cobro } from '@codelabs-pos/shared';
import { QrCode } from '../components/QrCode';
import { Button, ErrorText } from '../components/ui';
import { getJson, sendJson } from '../lib/api';
import { formatPesos } from '../lib/forms';

const POLL_MS = 2000;

const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Muestra el QR y espera el pago. La venta la guarda la api cuando Mercado Pago lo confirma. */
export function CobroQr({
  id,
  onPaid,
  onBack,
  onRetry,
  onDiscard,
  leaveLabel = 'Volver al carrito',
  isLeavable = false,
}: {
  id: string;
  onPaid: (cobro: Cobro) => void;
  /** Vuelve al carrito para cobrar de otra forma. */
  onBack: (notice: string | null) => void;
  /** Pide otro QR por la misma venta. Sin esto, no se ofrece. */
  onRetry?: () => void;
  /** El cliente pagó y la venta quedó para resolver: no hay que volver a cobrarla. */
  onDiscard: () => void;
  leaveLabel?: string;
  /** Se puede dejar esperando en segundo plano. */
  isLeavable?: boolean;
}) {
  const queryClient = useQueryClient();
  const queryKey = ['pos', 'cobro-qr', id];
  const query = useQuery({
    queryKey,
    queryFn: () => getJson(`/pagos/qr/${id}`, CobroQrSchema),
    refetchInterval: ({ state }) =>
      !state.data || state.data.status === 'PENDIENTE' ? POLL_MS : false,
    // Aunque la ventana quede atrás, la venta se tiene que confirmar.
    refetchIntervalInBackground: true,
    staleTime: 0,
  });
  const cancel = useMutation({
    mutationFn: () => sendJson('POST', `/pagos/qr/${id}/cancelar`, {}, CobroQrSchema),
    onSuccess: (cobro) => queryClient.setQueryData(queryKey, cobro),
  });
  const cobro = query.data;

  const handlers = useRef({ onPaid, onBack });
  useEffect(() => {
    handlers.current = { onPaid, onBack };
  });
  const isDone = useRef(false);
  useEffect(() => {
    if (!cobro || isDone.current) return;
    if (cobro.status === 'PAGADO') {
      isDone.current = true;
      handlers.current.onPaid(cobro);
    } else if (cobro.status === 'CANCELADO') {
      isDone.current = true;
      handlers.current.onBack(cobro.error);
    }
  }, [cobro]);

  // Sin conexión o con el QR vencido, la caja no puede quedar trabada.
  const canLeave = isLeavable || query.isError || cobro?.secondsLeft === 0;
  const leave = () =>
    onBack(
      'Si el cliente llegó a pagar, la venta se guarda sola. Miralo en "Ventas del turno" antes de cobrar.',
    );

  if (cobro?.status === 'VENCIDO') {
    return (
      <div role="alert" className="space-y-3">
        <p className="font-semibold text-alerta">El QR venció sin que se pagara.</p>
        {onRetry && (
          <Button className="w-full" onClick={onRetry}>
            Generar otro QR
          </Button>
        )}
        <Button className="w-full" variant="secondary" onClick={() => onBack(null)}>
          {leaveLabel}
        </Button>
      </div>
    );
  }
  if (cobro?.status === 'PARA_RESOLVER') {
    return (
      <div role="alert" className="space-y-3">
        <p className="font-semibold text-alerta">
          Entró un pago, pero la venta no se guardó. No la cobres de nuevo y avisale a un encargado.
        </p>
        <ErrorText error={cobro.error ? new Error(cobro.error) : null} />
        <Button className="w-full" onClick={onDiscard}>
          Entendido
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {cobro?.isTest && (
        <p className="text-center text-sm font-semibold text-alerta">Prueba · sin dinero real</p>
      )}
      {cobro?.qrData ? (
        <QrCode
          text={cobro.qrData}
          label="Código QR para pagar"
          className="mx-auto w-full max-w-72 rounded-2xl bg-white"
        />
      ) : (
        <p>Generando el QR…</p>
      )}
      {cobro && (
        <>
          <p className="text-center">
            Pagá con Mercado Pago{' '}
            <span className="block font-mono text-2xl font-bold">
              {formatPesos(cobro.amountCents)}
            </span>
          </p>
          <p role="status" className="text-center text-sm text-bata-suave">
            {cobro.secondsLeft > 0 ? (
              <>
                Esperando el pago · vence en{' '}
                <span className="font-mono">{formatTime(cobro.secondsLeft)}</span>
              </>
            ) : (
              'El QR venció. Confirmando que no se haya pagado…'
            )}
          </p>
        </>
      )}
      <ErrorText error={cancel.error ?? query.error} />
      <Button
        className="w-full"
        variant="warning"
        disabled={cancel.isPending || !cobro?.qrData}
        onClick={() => cancel.mutate()}
      >
        {cancel.isPending ? 'Cancelando…' : 'Cancelar el QR'}
      </Button>
      {canLeave && (
        <Button className="w-full" variant="secondary" onClick={leave}>
          {leaveLabel}
        </Button>
      )}
    </div>
  );
}
