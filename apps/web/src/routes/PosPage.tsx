import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { SessionInfoSchema, SucursalSchema } from '@codelabs-pos/shared';
import { canUseAdmin, useSession, useSessionContext } from '../auth/session';
import { LogoutButton } from '../components/LogoutButton';
import { PinSwitch } from '../components/PinSwitch';
import { Button, Card, ErrorText, SelectField } from '../components/ui';
import { getJson, sendJson } from '../lib/api';

function SucursalSelect() {
  const session = useSession();
  const { setSession } = useSessionContext();
  const sucursales = useQuery({
    queryKey: ['sucursales'],
    queryFn: () => getJson('/sucursales', SucursalSchema.array()),
  });
  const mutation = useMutation({
    mutationFn: (sucursalId: string) =>
      sendJson('POST', '/auth/sucursal', { sucursalId }, SessionInfoSchema),
    onSuccess: setSession,
  });
  const active = sucursales.data?.filter((sucursal) => sucursal.isActive) ?? [];
  if (active.length < 2) return null;

  return (
    <div className="max-w-sm space-y-2">
      <SelectField
        label="Sucursal de esta terminal"
        value={session.sucursal.id}
        disabled={mutation.isPending}
        onChange={(event) => mutation.mutate(event.target.value)}
      >
        {active.map((sucursal) => (
          <option key={sucursal.id} value={sucursal.id}>
            {sucursal.name}
          </option>
        ))}
      </SelectField>
      <ErrorText error={mutation.error} />
    </div>
  );
}

export function PosPage() {
  const session = useSession();
  const [isSwitching, setIsSwitching] = useState(false);

  return (
    <div className="mx-auto flex min-h-full max-w-5xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-bata/70">
            {session.comercio.name} · {session.sucursal.name}
          </p>
          <h1 className="text-2xl font-bold">Atiende {session.user.name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setIsSwitching(true)}>Cambiar cajero</Button>
          <Link
            to={canUseAdmin(session) ? '/admin' : '/login'}
            className="flex min-h-12 items-center rounded-xl px-4 underline"
          >
            Panel
          </Link>
          <LogoutButton />
        </div>
      </header>
      {isSwitching ? (
        <PinSwitch onClose={() => setIsSwitching(false)} />
      ) : (
        <>
          {session.canChangeSucursal && <SucursalSelect />}
          <Card>
            <p className="py-16 text-center text-bata/70">Acá va a estar la pantalla de venta.</p>
          </Card>
        </>
      )}
    </div>
  );
}
