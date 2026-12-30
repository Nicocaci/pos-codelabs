import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { logout } from '../lib/api';
import { Icon } from './icons';
import { Button, ErrorText } from './ui';

/** Pide confirmación: salir deja la terminal sin sesión hasta que alguien ponga la contraseña. */
export function LogoutButton({
  isIcon = false,
  confirmClassName = 'flex flex-wrap items-center gap-2',
  variant = 'secondary',
}: {
  isIcon?: boolean;
  /** Dónde y cómo se ve la confirmación. */
  confirmClassName?: string;
  variant?: 'secondary' | 'ghost';
}) {
  const [isConfirming, setIsConfirming] = useState(false);
  const mutation = useMutation({ mutationFn: logout });
  const confirmation = isConfirming && (
    <div role="group" aria-label="Confirmar la salida" className={confirmClassName}>
      <Button variant="warning" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
        Sí, salir
      </Button>
      <Button variant="secondary" onClick={() => setIsConfirming(false)}>
        Cancelar
      </Button>
      <ErrorText error={mutation.error} />
    </div>
  );

  if (isIcon) {
    return (
      <>
        <button
          type="button"
          aria-label="Salir"
          title="Salir"
          aria-expanded={isConfirming}
          className="flex size-11 shrink-0 items-center justify-center rounded-control text-bata-suave hover:bg-panel-alto hover:text-bata"
          onClick={() => setIsConfirming(!isConfirming)}
        >
          <Icon name="salir" />
        </button>
        {confirmation}
      </>
    );
  }
  return (
    confirmation || (
      <Button variant={variant} onClick={() => setIsConfirming(true)}>
        Salir
      </Button>
    )
  );
}
