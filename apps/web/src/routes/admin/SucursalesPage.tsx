import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SucursalSchema, type Sucursal } from '@codelabs-pos/shared';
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
import { Badge, Button, ErrorText, Field } from '../../components/ui';
import { getJson, sendJson } from '../../lib/api';
import { countText, readForm } from '../../lib/forms';

function SucursalForm({ sucursal, onDone }: { sucursal?: Sucursal; onDone: () => void }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (data: Partial<Omit<Sucursal, 'id'>>) =>
      sucursal
        ? sendJson('PATCH', `/sucursales/${sucursal.id}`, data, SucursalSchema)
        : sendJson('POST', '/sucursales', data, SucursalSchema),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['sucursales'] });
      onDone();
    },
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        const field = readForm(event);
        mutation.mutate({
          name: field('name'),
          address: field('address'),
          salesPoint: field('salesPoint') ? Number(field('salesPoint')) : null,
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Nombre" name="name" defaultValue={sucursal?.name} maxLength={80} required />
        <Field
          label="Dirección (opcional)"
          name="address"
          defaultValue={sucursal?.address ?? ''}
          maxLength={160}
        />
        <Field
          label="Punto de venta de ARCA (opcional)"
          name="salesPoint"
          inputMode="numeric"
          autoComplete="off"
          hint="Solo para facturar. Uno propio de esta sucursal, para web services."
          defaultValue={sucursal?.salesPoint ?? ''}
        />
      </div>
      <ErrorText error={mutation.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={mutation.isPending}>
          Guardar
        </Button>
        {sucursal && (
          <Button
            variant="warning"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate({ isActive: !sucursal.isActive })}
          >
            {sucursal.isActive ? 'Desactivar' : 'Activar'}
          </Button>
        )}
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

export function SucursalesPage() {
  const isOwner = useSession().user.role === 'DUENO';
  const [editing, setEditing] = useState<string | null>(null);
  const sucursales = useQuery({
    queryKey: ['sucursales'],
    queryFn: () => getJson('/sucursales', SucursalSchema.array()),
  });
  const close = () => setEditing(null);

  return (
    <section className="space-y-5">
      <PageHeader
        title="Sucursales"
        detail={countText(
          sucursales.data,
          ['sucursal', 'sucursales'],
          ['desactivada', 'desactivadas'],
        )}
      >
        {isOwner && (
          <Button
            variant={editing === null ? 'primary' : 'secondary'}
            onClick={() => setEditing('new')}
          >
            Nueva sucursal
          </Button>
        )}
      </PageHeader>
      {editing === 'new' && (
        <Block title="Nueva sucursal">
          <SucursalForm onDone={close} />
        </Block>
      )}
      {sucursales.data ? (
        <ListTable
          label="Sucursales"
          columns={[
            { label: 'Nombre' },
            { label: 'Dirección' },
            { label: 'Punto de venta' },
            ...(isOwner ? [{ label: 'Acciones', isActions: true }] : []),
          ]}
        >
          {sucursales.data.map((sucursal) =>
            editing === sucursal.id ? (
              <ListFormRow key={sucursal.id}>
                <SucursalForm sucursal={sucursal} onDone={close} />
              </ListFormRow>
            ) : (
              <ListRow key={sucursal.id}>
                <ListName>
                  <span className="mr-3">{sucursal.name}</span>
                  {!sucursal.isActive && <Badge tone="warning">Desactivada</Badge>}
                </ListName>
                <ListCell label="Dirección">{sucursal.address ?? 'Sin dirección'}</ListCell>
                <ListCell label="Punto de venta">
                  {sucursal.salesPoint === null ? (
                    '—'
                  ) : (
                    <span className="font-mono">{sucursal.salesPoint}</span>
                  )}
                </ListCell>
                {isOwner && (
                  <ListActions>
                    <Button variant="secondary" onClick={() => setEditing(sucursal.id)}>
                      Editar
                    </Button>
                  </ListActions>
                )}
              </ListRow>
            ),
          )}
        </ListTable>
      ) : (
        <Pending error={sucursales.error} />
      )}
    </section>
  );
}
