import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PinUserSchema, SessionInfoSchema, type PinUser } from '@codelabs-pos/shared';
import { useSessionContext } from '../auth/session';
import { getJson, sendJson } from '../lib/api';
import { Icon } from './icons';
import { Button, Card, ErrorText } from './ui';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

function PinPad({
  user,
  onBack,
  onDone,
}: {
  user: PinUser;
  onBack: () => void;
  onDone: () => void;
}) {
  const { setSession } = useSessionContext();
  const [pin, setPin] = useState('');
  const mutation = useMutation({
    mutationFn: () => sendJson('POST', '/auth/pin', { usuarioId: user.id, pin }, SessionInfoSchema),
    onSuccess: (session) => {
      setSession(session);
      onDone();
    },
    onError: () => setPin(''),
  });

  const canSubmit = pin.length >= 4 && !mutation.isPending;
  const { mutate } = mutation;
  const press = (digit: string) => setPin((value) => (value + digit).slice(0, 6));
  const erase = () => setPin((value) => value.slice(0, -1));

  // También con el teclado de la PC, sin tener que enfocar nada.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) setPin((value) => (value + event.key).slice(0, 6));
      else if (event.key === 'Backspace') setPin((value) => value.slice(0, -1));
      else if (event.key === 'Escape') onBack();
      else if (event.key === 'Enter') {
        // Evita que Enter además apriete el botón enfocado.
        event.preventDefault();
        if (canSubmit) mutate();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canSubmit, mutate, onBack]);

  return (
    <div className="mx-auto max-w-xs space-y-4 text-center">
      <h2 className="text-xl font-bold">PIN de {user.name}</h2>
      <p className="h-8 font-mono text-3xl tracking-[0.4em]" aria-label={`${pin.length} números`}>
        {'•'.repeat(pin.length)}
      </p>
      <ErrorText error={mutation.error} />
      <div className="grid grid-cols-3 gap-2 font-mono text-2xl">
        {KEYS.map((key) => (
          <Button key={key} variant="secondary" className="min-h-16" onClick={() => press(key)}>
            {key}
          </Button>
        ))}
        <Button variant="secondary" aria-label="Borrar" onClick={erase}>
          <Icon name="borrar" className="mx-auto size-6" />
        </Button>
        <Button variant="secondary" className="min-h-16" onClick={() => press('0')}>
          0
        </Button>
        <Button aria-label="Confirmar" disabled={!canSubmit} onClick={() => mutate()}>
          OK
        </Button>
      </div>
      <Button variant="secondary" className="w-full" onClick={onBack}>
        Elegir otro empleado
      </Button>
    </div>
  );
}

export function PinSwitch({ onClose }: { onClose: () => void }) {
  const [user, setUser] = useState<PinUser | null>(null);
  const users = useQuery({
    queryKey: ['pin-users'],
    queryFn: () => getJson('/auth/pin', PinUserSchema.array()),
  });

  return (
    <Card>
      {user ? (
        <PinPad user={user} onBack={() => setUser(null)} onDone={onClose} />
      ) : (
        <div className="space-y-4">
          <h2 className="text-xl font-bold">¿Quién atiende?</h2>
          <ErrorText error={users.error} />
          {users.isPending && <p className="text-bata-suave">Cargando…</p>}
          {users.data?.length === 0 && (
            <p>Todavía no hay empleados con PIN. Cargalos desde el panel.</p>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            {users.data?.map((item) => (
              <Button
                key={item.id}
                variant="secondary"
                className="min-h-20 text-lg"
                onClick={() => setUser(item)}
              >
                {item.name}
              </Button>
            ))}
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      )}
    </Card>
  );
}
