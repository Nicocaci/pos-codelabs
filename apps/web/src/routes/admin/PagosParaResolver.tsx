import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  formatARS,
  formatQuantity,
  PagoParaResolverSchema,
  type PagoParaResolver,
} from '@codelabs-pos/shared';
import { Block } from '../../components/Block';
import { Pending } from '../../components/States';
import { Button, ErrorText, Field } from '../../components/ui';
import { sendJson } from '../../lib/api';
import { formatDate, readForm } from '../../lib/forms';
import { PARA_RESOLVER_KEY, usePagosParaResolver } from '../../lib/pagos';

type Action = 'guardar-venta' | 'devolver' | 'resuelto';

function Pago({ pago }: { pago: PagoParaResolver }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<'devolver' | 'resuelto' | null>(null);
  const act = useMutation({
    mutationFn: ({ action, reason }: { action: Action; reason?: string }) =>
      sendJson(
        'POST',
        `/pagos/para-resolver/${pago.id}/${action}`,
        reason === undefined ? {} : { reason },
        PagoParaResolverSchema.array(),
      ),
    onSuccess: (rest) => {
      setConfirming(null);
      queryClient.setQueryData(PARA_RESOLVER_KEY, rest);
    },
  });
  const isRefunding = pago.refundStatus === 'PENDIENTE';
  const canSave = pago.kind === 'PAGO_SIN_VENTA' && pago.refundStatus === null;

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <p className="font-semibold">
        <span className="font-mono">{formatARS(pago.amountCents)}</span>
        {pago.kind === 'PAGO_SIN_VENTA'
          ? ' · Se pagó y la venta no se guardó'
          : ` · Falta devolver la venta N.º ${pago.ventaNumber}`}
      </p>
      <p className="text-sm text-bata-suave">
        {formatDate(pago.createdAt)} · {pago.sucursalName} · {pago.cajaName} · {pago.userName}
      </p>
      <p className="mt-2 text-sm">
        {pago.items.map(({ name, quantity }) => `${formatQuantity(quantity)} x ${name}`).join(', ')}
      </p>
      {isRefunding ? (
        <p className="mt-2 text-alerta">
          Devolución pedida. Se reintenta sola hasta que Mercado Pago la confirme.
        </p>
      ) : (
        <>
          {pago.error && <p className="mt-2 text-alerta">{pago.error}</p>}
          <ErrorText error={act.error} />
          {confirming === null && (
            <div className="mt-4 flex flex-wrap gap-2">
              {canSave && (
                <Button
                  variant="secondary"
                  disabled={act.isPending}
                  onClick={() => act.mutate({ action: 'guardar-venta' })}
                >
                  Guardar la venta
                </Button>
              )}
              <Button
                variant="warning"
                disabled={act.isPending}
                onClick={() => setConfirming('devolver')}
              >
                {pago.refundStatus === 'FALLIDA'
                  ? 'Reintentar la devolución'
                  : 'Devolver el dinero'}
              </Button>
              <Button
                variant="secondary"
                disabled={act.isPending}
                onClick={() => setConfirming('resuelto')}
              >
                Ya lo resolví
              </Button>
            </div>
          )}
          {confirming === 'devolver' && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <p className="w-full">
                Se devuelven {formatARS(pago.amountCents)} al cliente por Mercado Pago.
              </p>
              <Button
                variant="warning"
                disabled={act.isPending}
                onClick={() => act.mutate({ action: 'devolver' })}
              >
                {act.isPending ? 'Devolviendo…' : 'Sí, devolver'}
              </Button>
              <Button variant="secondary" onClick={() => setConfirming(null)}>
                Volver
              </Button>
            </div>
          )}
          {confirming === 'resuelto' && (
            <form
              className="mt-4 space-y-3"
              onSubmit={(event) =>
                act.mutate({ action: 'resuelto', reason: readForm(event)('reason') })
              }
            >
              <Field label="¿Qué hiciste?" name="reason" maxLength={160} required autoFocus />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={act.isPending}>
                  Marcar como resuelto
                </Button>
                <Button variant="secondary" onClick={() => setConfirming(null)}>
                  Volver
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </li>
  );
}

/** Pagos que entraron sin venta y devoluciones que no salieron. */
export function PagosParaResolver() {
  const pagos = usePagosParaResolver();
  return (
    <Block title="Pagos para resolver">
      {pagos.data ? <ErrorText error={pagos.error} /> : <Pending error={pagos.error} />}
      {pagos.data?.length === 0 && <p className="text-bata-suave">No hay nada para resolver.</p>}
      {pagos.data && pagos.data.length > 0 && (
        <ul className="divide-y divide-linea">
          {pagos.data.map((pago) => (
            <Pago key={pago.id} pago={pago} />
          ))}
        </ul>
      )}
    </Block>
  );
}
