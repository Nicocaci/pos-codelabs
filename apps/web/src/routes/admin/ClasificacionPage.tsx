import { useState } from 'react';
import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ProveedorSchema, RubroSchema, type Proveedor, type Rubro } from '@codelabs-pos/shared';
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
import { Empty, Pending } from '../../components/States';
import { Badge, Button, ErrorText, Field } from '../../components/ui';
import { sendJson } from '../../lib/api';
import { useProveedores, useRubros } from '../../lib/catalogo';
import { countText, readForm } from '../../lib/forms';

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
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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

  const columns = [
    { label: 'Nombre' },
    ...(kind === 'proveedores' ? [{ label: 'Teléfono' }, { label: 'Notas' }] : []),
    { label: 'Acciones', isActions: true },
  ];
  const items = query.data ?? [];

  return (
    <section className="space-y-5">
      <PageHeader
        title={title}
        detail={countText(query.data, [singular, kind], ['desactivado', 'desactivados'])}
      >
        <Button
          variant={editing === null ? 'primary' : 'secondary'}
          onClick={() => setEditing('new')}
        >
          Nuevo {singular}
        </Button>
      </PageHeader>
      {editing === 'new' && (
        <Block title={`Nuevo ${singular}`}>
          <ItemForm kind={kind} onDone={close} />
        </Block>
      )}
      {!query.data && <Pending error={query.error} />}
      {query.data?.length === 0 && editing !== 'new' && (
        <Empty>Todavía no cargaste ningún {singular}.</Empty>
      )}
      {items.length > 0 && (
        <ListTable label={title} columns={columns}>
          {items.map((item) =>
            editing === item.id ? (
              <ListFormRow key={item.id}>
                <ItemForm kind={kind} item={item} onDone={close} />
              </ListFormRow>
            ) : (
              <ListRow key={item.id}>
                <ListName>
                  <span className="mr-3">{item.name}</span>
                  {!item.isActive && <Badge tone="warning">Desactivado</Badge>}
                </ListName>
                {kind === 'proveedores' && (
                  <>
                    <ListCell label="Teléfono">{item.phone ?? '—'}</ListCell>
                    <ListCell label="Notas">{item.notes ?? '—'}</ListCell>
                  </>
                )}
                <ListActions>
                  <Button variant="secondary" onClick={() => setEditing(item.id)}>
                    Editar
                  </Button>
                </ListActions>
              </ListRow>
            ),
          )}
        </ListTable>
      )}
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
