import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { logout } from '../lib/api';
import { Button, ErrorText } from './ui';

/** Pide confirmación: salir deja la terminal sin sesión hasta que alguien ponga la contraseña. */
export function LogoutButton() {
  const [isConfirming, setIsConfirming] = useState(false);
  const mutation = useMutation({ mutationFn: logout });

  if (!isConfirming) {
    return (
      <Button variant="secondary" onClick={() => setIsConfirming(true)}>
        Salir
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="warning" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
        Sí, salir
      </Button>
      <Button variant="secondary" onClick={() => setIsConfirming(false)}>
        Cancelar
      </Button>
      <ErrorText error={mutation.error} />
    </div>
  );
}
