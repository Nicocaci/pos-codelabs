import { useState } from 'react';
import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ProveedorSchema, RubroSchema, type Proveedor, type Rubro } from '@codelabs-pos/shared';
import { Button, Card, ErrorText, Field } from '../../components/ui';
import { sendJson } from '../../lib/api';
import { useProveedores, useRubros } from '../../lib/catalogo';
import { readForm } from '../../lib/forms';

type Kind = 'rubros' | 'proveedores';
type Item = Rubro & Partial<Pick<Proveedor, 'phone' | 'notes'>>;

function ItemForm({ kind, item, onDone }: { kind: Kind; item?: Item; onDone: () => void }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (data: object) => {
      const schema = kind === 'rubros' ? RubroSchema : ProveedorSchema;
      return item
        ? sendJson<Item>('PATCH', `/${kind}/${item.id}`, data, schema)
        : sendJson<Item>('POST', `/${kind}`, data, schema);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [kind] }),
        queryClient.invalidateQueries({ queryKey: ['productos'] }),
      ]);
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
          ...(kind === 'proveedores' ? { phone: field('phone'), notes: field('notes') } : {}),
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Nombre"
          name="name"
          defaultValue={item?.name}
          maxLength={80}
          required
          autoFocus
        />
        {kind === 'proveedores' && (
          <>
            <Field
              label="Teléfono (opcional)"
              name="phone"
              type="tel"
              defaultValue={item?.phone ?? ''}
              maxLength={40}
            />
            <Field
              label="Notas (opcional)"
              name="notes"
              defaultValue={item?.notes ?? ''}
              maxLength={300}
            />
          </>
        )}
      </div>
      <ErrorText error={mutation.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={mutation.isPending}>
          Guardar
        </Button>
        {item && (
          <Button
            variant="warning"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate({ isActive: !item.isActive })}
          >
            {item.isActive ? 'Desactivar' : 'Activar'}
          </Button>
        )}
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function ClasificacionPage({
  kind,
  title,
  singular,
  query,
}: {
  kind: Kind;
  title: string;
  singular: string;
  query: UseQueryResult<Item[]>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const close = () => setEditing(null);

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-xl font-bold">{title}</h2>
        <Button onClick={() => setEditing('new')}>Nuevo {singular}</Button>
      </div>
      {editing === 'new' && (
        <Card>
          <ItemForm kind={kind} onDone={close} />
        </Card>
      )}
      {query.isPending && <p>Cargando…</p>}
      <ErrorText error={query.error} />
      {query.data?.length === 0 && editing !== 'new' && (
        <p className="text-bata/70">Todavía no cargaste ningún {singular}.</p>
      )}
      {query.data?.map((item) => (
        <Card key={item.id}>
          {editing === item.id ? (
            <ItemForm kind={kind} item={item} onDone={close} />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-semibold">
                  {item.name}
                  {!item.isActive && <span className="text-alerta"> · Desactivado</span>}
                </p>
                {(item.phone || item.notes) && (
                  <p className="text-sm text-bata/70">
                    {[item.phone, item.notes].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
              <Button variant="secondary" onClick={() => setEditing(item.id)}>
                Editar
              </Button>
            </div>
          )}
        </Card>
      ))}
    </section>
  );
}

export function RubrosPage() {
  return <ClasificacionPage kind="rubros" title="Rubros" singular="rubro" query={useRubros()} />;
}

export function ProveedoresPage() {
  return (
    <ClasificacionPage
      kind="proveedores"
      title="Proveedores"
      singular="proveedor"
      query={useProveedores()}
    />
  );
}
