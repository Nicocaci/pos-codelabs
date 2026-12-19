import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SucursalSchema, type Sucursal } from '@codelabs-pos/shared';
import { useSession } from '../../auth/session';
import { Button, Card, ErrorText, Field } from '../../components/ui';
import { getJson, sendJson } from '../../lib/api';
import { readForm } from '../../lib/forms';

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
      <div className="grid gap-4 sm:grid-cols-2">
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
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xl font-bold">Sucursales</h2>
        {isOwner && <Button onClick={() => setEditing('new')}>Nueva sucursal</Button>}
      </div>
      {editing === 'new' && (
        <Card>
          <SucursalForm onDone={close} />
        </Card>
      )}
      {sucursales.isPending && <p>Cargando…</p>}
      <ErrorText error={sucursales.error} />
      {sucursales.data?.map((sucursal) => (
        <Card key={sucursal.id}>
          {editing === sucursal.id ? (
            <SucursalForm sucursal={sucursal} onDone={close} />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-semibold">
                  {sucursal.name}
                  {!sucursal.isActive && <span className="text-alerta"> · Desactivada</span>}
                </p>
                <p className="text-sm text-bata/70">
                  {sucursal.address ?? 'Sin dirección'}
                  {sucursal.salesPoint !== null && ` · Punto de venta ${sucursal.salesPoint}`}
                </p>
              </div>
              {isOwner && (
                <Button variant="secondary" onClick={() => setEditing(sucursal.id)}>
                  Editar
                </Button>
              )}
            </div>
          )}
        </Card>
      ))}
    </section>
  );
}
