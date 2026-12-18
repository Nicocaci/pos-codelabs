import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SucursalSchema, UsuarioSchema, type Rol, type Usuario } from '@codelabs-pos/shared';
import { useSession } from '../../auth/session';
import { Button, Card, ErrorText, Field, SelectField } from '../../components/ui';
import { getJson, putJson, sendJson } from '../../lib/api';
import { readForm } from '../../lib/forms';

const ROLE_NAMES: Record<Rol, string> = {
  DUENO: 'Dueño',
  ENCARGADO: 'Encargado',
  CAJERO: 'Cajero',
};

const pinProps = {
  type: 'password',
  inputMode: 'numeric',
  autoComplete: 'off',
  minLength: 4,
  maxLength: 6,
} as const;

const passwordProps = {
  type: 'password',
  autoComplete: 'new-password',
  minLength: 8,
  maxLength: 128,
} as const;

function useRefreshUsers() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['usuarios'] });
}

function EmpleadoForm({ user, onDone }: { user?: Usuario; onDone: () => void }) {
  const isOwner = useSession().user.role === 'DUENO';
  const refresh = useRefreshUsers();
  const [role, setRole] = useState<Rol>(user?.role ?? 'CAJERO');
  const sucursales = useQuery({
    queryKey: ['sucursales'],
    queryFn: () => getJson('/sucursales', SucursalSchema.array()),
  });
  const mutation = useMutation({
    mutationFn: (data: object) =>
      user
        ? sendJson('PATCH', `/usuarios/${user.id}`, data, UsuarioSchema)
        : sendJson('POST', '/usuarios', data, UsuarioSchema),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });
  const isEditingOwner = user?.role === 'DUENO';
  const options = sucursales.data?.filter((s) => s.isActive || s.id === user?.sucursalId) ?? [];

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        const field = readForm(event);
        // El encargado no elige rol ni sucursal: los resuelve la api.
        const assignment =
          isOwner && !isEditingOwner ? { role, sucursalId: field('sucursalId') || null } : {};
        const password = String(new FormData(event.currentTarget).get('password') ?? '');
        mutation.mutate({
          name: field('name'),
          ...(user ? {} : { role: 'CAJERO' }),
          ...assignment,
          email: field('email') || undefined,
          ...(user ? {} : { password: password || undefined, pin: field('pin') || undefined }),
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" name="name" defaultValue={user?.name} maxLength={80} required />
        {isOwner && !isEditingOwner && (
          <>
            <SelectField
              label="Rol"
              value={role}
              onChange={(event) => setRole(event.target.value as Rol)}
            >
              <option value="CAJERO">{ROLE_NAMES.CAJERO}</option>
              <option value="ENCARGADO">{ROLE_NAMES.ENCARGADO}</option>
            </SelectField>
            {sucursales.data && (
              <SelectField label="Sucursal" name="sucursalId" defaultValue={user?.sucursalId ?? ''}>
                <option value="">Todas</option>
                {options.map((sucursal) => (
                  <option key={sucursal.id} value={sucursal.id}>
                    {sucursal.name}
                  </option>
                ))}
              </SelectField>
            )}
          </>
        )}
        <Field
          label={role === 'CAJERO' ? 'Email (opcional)' : 'Email'}
          name="email"
          type="email"
          autoComplete="off"
          defaultValue={user?.email ?? ''}
          required={role !== 'CAJERO' || Boolean(user?.email)}
        />
        {!user && (
          <>
            <Field
              label={role === 'CAJERO' ? 'Contraseña (si tiene email)' : 'Contraseña'}
              name="password"
              hint="8 caracteres o más"
              required={role !== 'CAJERO'}
              {...passwordProps}
            />
            <Field label="PIN" name="pin" hint="Entre 4 y 6 números" {...pinProps} />
          </>
        )}
      </div>
      <ErrorText error={mutation.error ?? sucursales.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={mutation.isPending || (isOwner && !sucursales.data)}>
          Guardar
        </Button>
        {user && !isEditingOwner && (
          <Button
            variant="warning"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate({ isActive: !user.isActive })}
          >
            {user.isActive ? 'Desactivar' : 'Activar'}
          </Button>
        )}
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function CredentialForm({
  user,
  kind,
  onDone,
}: {
  user: Usuario;
  kind: 'pin' | 'password';
  onDone: () => void;
}) {
  const refresh = useRefreshUsers();
  const mutation = useMutation({
    mutationFn: (value: string) => putJson(`/usuarios/${user.id}/${kind}`, { [kind]: value }),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });

  return (
    <form
      className="max-w-sm space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate(String(new FormData(event.currentTarget).get('value')));
      }}
    >
      {kind === 'pin' ? (
        <Field
          label={`PIN nuevo de ${user.name}`}
          name="value"
          hint="Entre 4 y 6 números"
          required
          autoFocus
          {...pinProps}
        />
      ) : (
        <Field
          label={`Contraseña nueva de ${user.name}`}
          name="value"
          hint="8 caracteres o más. Se cierran las sesiones que haya abierto."
          required
          autoFocus
          {...passwordProps}
        />
      )}
      <ErrorText error={mutation.error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={mutation.isPending}>
          Guardar
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

type Editing = { id: string; mode: 'data' | 'pin' | 'password' } | 'new' | null;

export function EmpleadosPage() {
  const isOwner = useSession().user.role === 'DUENO';
  const [editing, setEditing] = useState<Editing>(null);
  const users = useQuery({
    queryKey: ['usuarios'],
    queryFn: () => getJson('/usuarios', UsuarioSchema.array()),
  });
  const close = () => setEditing(null);

  const renderUser = (user: Usuario) => {
    if (editing !== null && editing !== 'new' && editing.id === user.id) {
      return editing.mode === 'data' ? (
        <EmpleadoForm user={user} onDone={close} />
      ) : (
        <CredentialForm user={user} kind={editing.mode} onDone={close} />
      );
    }
    return (
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-semibold">
            {user.name}
            {!user.isActive && <span className="text-alerta"> · Desactivado</span>}
          </p>
          <p className="text-sm text-bata/70">
            {ROLE_NAMES[user.role]} · {user.email ?? 'Sin email'} ·{' '}
            {user.hasPin ? 'Con PIN' : 'Sin PIN'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setEditing({ id: user.id, mode: 'data' })}>
            Editar
          </Button>
          <Button variant="secondary" onClick={() => setEditing({ id: user.id, mode: 'pin' })}>
            Cambiar PIN
          </Button>
          {isOwner && user.role !== 'DUENO' && user.email && (
            <Button
              variant="secondary"
              onClick={() => setEditing({ id: user.id, mode: 'password' })}
            >
              Cambiar contraseña
            </Button>
          )}
        </div>
      </div>
    );
  };

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xl font-bold">Empleados</h2>
        <Button onClick={() => setEditing('new')}>Nuevo empleado</Button>
      </div>
      {editing === 'new' && (
        <Card>
          <EmpleadoForm onDone={close} />
        </Card>
      )}
      {users.isPending && <p>Cargando…</p>}
      <ErrorText error={users.error} />
      {users.data?.map((user) => (
        <Card key={user.id}>{renderUser(user)}</Card>
      ))}
    </section>
  );
}
