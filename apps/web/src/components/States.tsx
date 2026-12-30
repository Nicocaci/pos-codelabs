import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ErrorText } from './ui';

/** Lo que se muestra mientras no hay datos. Si falló, deja reintentar sin recargar la página. */
export function Pending({ error }: { error: Error | null }) {
  const queryClient = useQueryClient();
  const [isRetrying, setIsRetrying] = useState(false);
  if (!error) return <p className="text-bata-suave">Cargando…</p>;

  // Cuando se corta la conexión suele fallar más de un pedido: se repiten todos los de la pantalla.
  const retry = async () => {
    setIsRetrying(true);
    await queryClient.refetchQueries({
      type: 'active',
      predicate: ({ state }) => state.status === 'error',
    });
    setIsRetrying(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
      <ErrorText error={error} />
      <Button variant="secondary" disabled={isRetrying} onClick={() => void retry()}>
        {isRetrying ? 'Reintentando…' : 'Reintentar'}
      </Button>
    </div>
  );
}

/** Una lista sin nada para mostrar, con lo que se puede hacer si hace falta. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl bg-panel px-6 py-12 text-center text-bata-suave">
      <p className="max-w-lg">{children}</p>
      {action}
    </div>
  );
}
