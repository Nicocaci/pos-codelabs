import { useMutation } from '@tanstack/react-query';
import { PriceChangeResultSchema } from '@codelabs-pos/shared';
import { GroupSelect } from '../../components/GroupSelect';
import { PriceTable } from '../../components/PriceTable';
import { PageHeader } from '../../components/PageHeader';
import { Button, Card, ErrorText, Field, SelectField } from '../../components/ui';
import { sendJson } from '../../lib/api';
import { useProveedores, useRefreshCatalog, useRubros } from '../../lib/catalogo';
import { readForm } from '../../lib/forms';

interface Request {
  percent: number;
  rubroId: string | null;
  proveedorId: string | null;
  roundToCents: number | null;
}

export function AumentosPage() {
  const rubros = useRubros();
  const proveedores = useProveedores();
  const refresh = useRefreshCatalog();
  const preview = useMutation({
    mutationFn: (request: Request) =>
      sendJson('POST', '/productos/aumentos/vista-previa', request, PriceChangeResultSchema),
  });
  const apply = useMutation({
    mutationFn: (request: Request & { catalogVersion: number }) =>
      sendJson('POST', '/productos/aumentos', request, PriceChangeResultSchema),
    // Se aplique o no, la vista previa ya no vale.
    onSettled: () => preview.reset(),
    onSuccess: refresh,
  });
  const { data, variables } = preview;

  return (
    <section className="space-y-4">
      <PageHeader title="Aumentos masivos" />
      <Card>
        <form
          className="space-y-4"
          onChange={() => {
            preview.reset();
            apply.reset();
          }}
          onSubmit={(event) => {
            const field = readForm(event);
            const percent = Number(field('percent').replace(',', '.'));
            apply.reset();
            preview.mutate({
              percent: field('direction') === 'down' ? -percent : percent,
              rubroId: field('rubroId') || null,
              proveedorId: field('proveedorId') || null,
              roundToCents: Number(field('roundToCents')) || null,
            });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <SelectField label="Cambio" name="direction">
              <option value="up">Aumentar</option>
              <option value="down">Bajar</option>
            </SelectField>
            <Field
              label="Porcentaje"
              name="percent"
              inputMode="decimal"
              autoComplete="off"
              pattern="\d{1,3}([.,]\d{1,2})?"
              title="Un número positivo, con hasta 2 decimales"
              placeholder="10"
              required
            />
            <SelectField label="Redondeo" name="roundToCents">
              <option value="">Sin redondeo</option>
              <option value="1000">A $ 10</option>
              <option value="5000">A $ 50</option>
              <option value="10000">A $ 100</option>
            </SelectField>
            <GroupSelect
              label="Rubro"
              name="rubroId"
              emptyLabel="Todos"
              groups={rubros.data ?? []}
            />
            <GroupSelect
              label="Proveedor"
              name="proveedorId"
              emptyLabel="Todos"
              groups={proveedores.data ?? []}
            />
          </div>
          <ErrorText error={rubros.error ?? proveedores.error ?? preview.error ?? apply.error} />
          <Button
            type="submit"
            variant={data ? 'secondary' : 'primary'}
            // Sin las listas no se puede filtrar, y se aumentaría todo sin querer.
            disabled={!rubros.data || !proveedores.data || preview.isPending || apply.isPending}
          >
            Ver cómo quedan los precios
          </Button>
        </form>
      </Card>
      {apply.data && (
        <p role="status" className="text-reactivo">
          Listo: cambió el precio de {apply.data.total}{' '}
          {apply.data.total === 1 ? 'producto' : 'productos'}.
        </p>
      )}
      {data?.total === 0 && <p className="text-bata/70">Ningún producto cambia de precio.</p>}
      {data && data.total > 0 && (
        <Card>
          <div className="space-y-4">
            <PriceTable
              total={data.total}
              rows={data.items.map(({ id, ...item }) => ({ key: id, ...item }))}
            />
            <Button
              disabled={apply.isPending}
              onClick={() =>
                variables && apply.mutate({ ...variables, catalogVersion: data.catalogVersion })
              }
            >
              Aplicar a {data.total} {data.total === 1 ? 'producto' : 'productos'}
            </Button>
          </div>
        </Card>
      )}
    </section>
  );
}
