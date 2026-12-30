import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CajaSchema, SucursalSchema, type Caja } from '@codelabs-pos/shared';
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
import { getJson, sendJson } from '../../lib/api';
import { countText, readForm } from '../../lib/forms';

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
    <section className="space-y-5">
      <PageHeader
        title="Cajas"
        detail={countText(cajas.data, ['caja', 'cajas'], ['desactivada', 'desactivadas'])}
      >
        {isOwner && (
          <Button
            variant={editing === null ? 'primary' : 'secondary'}
            onClick={() => setEditing('new')}
          >
            Nueva caja
          </Button>
        )}
      </PageHeader>
      {editing === 'new' && (
        <Block title="Nueva caja">
          <CajaForm onDone={close} />
        </Block>
      )}
      {!cajas.data && <Pending error={cajas.error} />}
      {cajas.data && cajas.data.length > 0 && (
        <ListTable
          label="Cajas"
          columns={[
            { label: 'Nombre' },
            { label: 'Sucursal' },
            { label: 'Estado' },
            ...(isOwner ? [{ label: 'Acciones', isActions: true }] : []),
          ]}
        >
          {cajas.data.map((caja) =>
            editing === caja.id ? (
              <ListFormRow key={caja.id}>
                <CajaForm caja={caja} onDone={close} />
              </ListFormRow>
            ) : (
              <ListRow key={caja.id}>
                <ListName>{caja.name}</ListName>
                <ListCell label="Sucursal">{caja.sucursal.name}</ListCell>
                <ListCell label="Estado">
                  {!caja.isActive ? (
                    <Badge tone="warning">Desactivada</Badge>
                  ) : caja.isOpen ? (
                    <Badge tone="success">Abierta</Badge>
                  ) : (
                    <Badge tone="neutral">Cerrada</Badge>
                  )}
                </ListCell>
                {isOwner && (
                  <ListActions>
                    <Button variant="secondary" onClick={() => setEditing(caja.id)}>
                      Editar
                    </Button>
                  </ListActions>
                )}
              </ListRow>
            ),
          )}
        </ListTable>
      )}
    </section>
  );
}
