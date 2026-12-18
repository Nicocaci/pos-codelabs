import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CajaSchema, SucursalSchema, type Caja } from '@codelabs-pos/shared';
import { useSession } from '../../auth/session';
import { Button, Card, ErrorText, Field, SelectField } from '../../components/ui';
import { getJson, sendJson } from '../../lib/api';
import { readForm } from '../../lib/forms';

function CajaForm({ caja, onDone }: { caja?: Caja; onDone: () => void }) {
  const { sucursal } = useSession();
  const queryClient = useQueryClient();
  const sucursales = useQuery({
    queryKey: ['sucursales'],
    queryFn: () => getJson('/sucursales', SucursalSchema.array()),
  });
  const mutation = useMutation({
    mutationFn: (data: object) =>
      caja
        ? sendJson('PATCH', `/cajas/${caja.id}`, data, CajaSchema)
        : sendJson('POST', '/cajas', data, CajaSchema),
    onSuccess: async () => {
      await Promise.all(
        ['cajas', 'pos'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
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
          ...(caja ? {} : { sucursalId: field('sucursalId') }),
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Nombre"
          name="name"
          defaultValue={caja?.name}
          maxLength={80}
          required
          autoFocus
        />
        {!caja && sucursales.data && (
          <SelectField label="Sucursal" name="sucursalId" defaultValue={sucursal.id}>
            {sucursales.data
              .filter((item) => item.isActive)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </SelectField>
        )}
      </div>
      <ErrorText error={mutation.error ?? sucursales.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={mutation.isPending || (!caja && !sucursales.data)}>
          Guardar
        </Button>
        {caja && (
          <Button
            variant="warning"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate({ isActive: !caja.isActive })}
          >
            {caja.isActive ? 'Desactivar' : 'Activar'}
          </Button>
        )}
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

export function CajasPage() {
  const isOwner = useSession().user.role === 'DUENO';
  const [editing, setEditing] = useState<string | null>(null);
  const cajas = useQuery({
    queryKey: ['cajas'],
    queryFn: () => getJson('/cajas', CajaSchema.array()),
  });
  const close = () => setEditing(null);
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xl font-bold">Cajas</h2>
        {isOwner && <Button onClick={() => setEditing('new')}>Nueva caja</Button>}
      </div>
      {editing === 'new' && (
        <Card>
          <CajaForm onDone={close} />
        </Card>
      )}
      {cajas.isPending && <p>Cargando…</p>}
      <ErrorText error={cajas.error} />
      {cajas.data?.map((caja) => (
        <Card key={caja.id}>
          {editing === caja.id ? (
            <CajaForm caja={caja} onDone={close} />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-semibold">
                  {caja.name}
                  {!caja.isActive && <span className="text-alerta"> · Desactivada</span>}
                  {caja.isOpen && <span className="text-reactivo"> · Abierta</span>}
                </p>
                <p className="text-sm text-bata/70">{caja.sucursal.name}</p>
              </div>
              {isOwner && (
                <Button variant="secondary" onClick={() => setEditing(caja.id)}>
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
