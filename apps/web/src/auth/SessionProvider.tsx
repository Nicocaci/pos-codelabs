import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SessionInfo } from '@codelabs-pos/shared';
import { Button } from '../components/ui';
import { refreshSession, setSessionListener } from '../lib/api';
import { SessionContext } from './session';

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'offline'>('loading');

  const start = useCallback(() => {
    refreshSession().then(
      () => setStatus('ready'),
      () => setStatus('offline'),
    );
  }, []);

  useEffect(() => {
    setSessionListener(setSession);
    start();
  }, [start]);

  // Al cambiar de usuario o sucursal no puede quedar en pantalla nada del anterior.
  const owner = session && `${session.user.id}/${session.sucursal.id}/${session.isPinMode}`;
  useEffect(() => () => queryClient.clear(), [owner, queryClient]);

  const value = useMemo(() => ({ session, setSession }), [session]);

  if (status === 'ready') return <SessionContext value={value}>{children}</SessionContext>;
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-4 p-6">
      {status === 'loading' ? (
        <p className="text-bata-suave">Cargando…</p>
      ) : (
        <>
          <p role="alert">No se pudo conectar con el servidor.</p>
          <Button
            onClick={() => {
              setStatus('loading');
              start();
            }}
          >
            Reintentar
          </Button>
        </>
      )}
    </main>
  );
}
