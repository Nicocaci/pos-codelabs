import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SucursalSchema, UsuarioSchema, type Rol, type Usuario } from '@codelabs-pos/shared';
import { useSession } from '../../auth/session';
import { Block } from '../../components/Block';
import {
  ListActions,
  ListCell,
  ListFormRow,
  ListName,
  ListRow,
  ListTable,
} from '../../components/ListTable';
import { PageHeader } from '../../components/PageHeader';
import { Pending } from '../../components/States';
import { Badge, Button, ErrorText, Field, SelectField } from '../../components/ui';
import { getJson, putJson, sendJson } from '../../lib/api';
import { countText, readForm } from '../../lib/forms';
import { ROLE_NAMES } from '../../lib/roles';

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
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
      return (
        <ListFormRow key={user.id}>
          {editing.mode === 'data' ? (
            <EmpleadoForm user={user} onDone={close} />
          ) : (
            <CredentialForm user={user} kind={editing.mode} onDone={close} />
          )}
        </ListFormRow>
      );
    }
    return (
      <ListRow key={user.id}>
        <ListName>
          <span className="mr-3">{user.name}</span>
          {!user.isActive && <Badge tone="warning">Desactivado</Badge>}
        </ListName>
        <ListCell label="Rol">{ROLE_NAMES[user.role]}</ListCell>
        <ListCell label="Email">
          <span className="block wrap-anywhere @min-[40rem]:min-w-30">
            {user.email ?? 'Sin email'}
          </span>
        </ListCell>
        <ListCell label="PIN">{user.hasPin ? 'Con PIN' : 'Sin PIN'}</ListCell>
        <ListActions isWide>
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
        </ListActions>
      </ListRow>
    );
  };

  return (
    <section className="space-y-5">
      <PageHeader
        title="Empleados"
        detail={countText(users.data, ['empleado', 'empleados'], ['desactivado', 'desactivados'])}
      >
        <Button
          variant={editing === null ? 'primary' : 'secondary'}
          onClick={() => setEditing('new')}
        >
          Nuevo empleado
        </Button>
      </PageHeader>
      {editing === 'new' && (
        <Block title="Nuevo empleado">
          <EmpleadoForm onDone={close} />
        </Block>
      )}
      {!users.data && <Pending error={users.error} />}
      {users.data && users.data.length > 0 && (
        <ListTable
          label="Empleados"
          columns={[
            { label: 'Nombre' },
            { label: 'Rol' },
            { label: 'Email' },
            { label: 'PIN' },
            { label: 'Acciones', isActions: true },
          ]}
        >
          {users.data.map(renderUser)}
        </ListTable>
      )}
    </section>
  );
}
