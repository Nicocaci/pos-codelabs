import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '../lib/api';
import { formatDateTime } from '../lib/dates';

type Tone = 'ok' | 'error' | 'pending';

const toneClasses: Record<Tone, string> = {
  ok: 'bg-reactivo text-tinta',
  error: 'bg-alerta text-tinta',
  pending: 'bg-probeta text-bata',
};

function StatusRow({ label, value, tone }: { label: string; value: string; tone: Tone }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <dt className="text-bata/80">{label}</dt>
      <dd className={`rounded-md px-3 py-1 font-mono text-sm font-semibold ${toneClasses[tone]}`}>
        {value}
      </dd>
    </div>
  );
}

export function HealthPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    refetchInterval: 10_000,
    retry: false,
  });

  const apiTone: Tone = health.isPending
    ? 'pending'
    : health.data?.status === 'ok'
      ? 'ok'
      : 'error';
  const apiText = health.isPending
    ? 'Consultando…'
    : health.isError
      ? 'Sin conexión'
      : health.data.status === 'ok'
        ? 'Funcionando'
        : 'Con problemas';

  const dbTone: Tone = !health.data ? 'pending' : health.data.database === 'up' ? 'ok' : 'error';
  const dbText = !health.data ? '—' : health.data.database === 'up' ? 'Conectada' : 'Sin conexión';

  return (
    <main className="flex min-h-full items-center justify-center p-6">
      <section className="w-full max-w-md rounded-2xl bg-probeta/40 p-8 ring-1 ring-probeta">
        <p className="font-mono text-sm tracking-widest text-reactivo uppercase">Codelabs POS</p>
        <h1 className="mt-2 text-3xl font-bold">Estado del sistema</h1>

        <dl className="mt-6 divide-y divide-probeta">
          <StatusRow label="API" value={apiText} tone={apiTone} />
          <StatusRow label="Base de datos" value={dbText} tone={dbTone} />
        </dl>

        {health.isError && (
          <p role="alert" className="mt-4 text-sm text-alerta">
            {health.error.message} ¿Está levantada la api? Probá con <code>pnpm dev</code>.
          </p>
        )}

        {health.data && (
          <p className="mt-6 font-mono text-xs text-bata/60">
            Última respuesta: {formatDateTime(health.data.timestamp)}
          </p>
        )}

        <button
          type="button"
          onClick={() => void health.refetch()}
          disabled={health.isFetching}
          className="mt-6 min-h-12 w-full rounded-xl bg-reactivo px-4 text-lg font-semibold text-tinta transition hover:brightness-110 disabled:opacity-60"
        >
          {health.isFetching ? 'Consultando…' : 'Volver a consultar'}
        </button>
      </section>
    </main>
  );
}
