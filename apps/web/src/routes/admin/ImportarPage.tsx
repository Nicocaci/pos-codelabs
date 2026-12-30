import { useMutation } from '@tanstack/react-query';
import { ImportResultSchema, type ImportResult } from '@codelabs-pos/shared';
import { useSession } from '../../auth/session';
import { PriceTable } from '../../components/PriceTable';
import { PageHeader } from '../../components/PageHeader';
import { Button, Card, ErrorText } from '../../components/ui';
import { sendJson } from '../../lib/api';
import { useRefreshCatalog } from '../../lib/catalogo';
import { readSheetFile, type ParsedSheet } from '../../lib/sheet';

const ACTION_NAMES: Record<ImportResult['items'][number]['action'], string> = {
  CREAR: 'Nuevo',
  ACTUALIZAR: 'Se actualiza',
  IGUAL: 'Sin cambios',
};

function Preview({ result, ignored }: { result: ImportResult; ignored: string[] }) {
  const counts = [
    ['Nuevos', result.created],
    ['Se actualizan', result.updated],
    ['Sin cambios', result.unchanged],
    ['Con errores', result.errors.length],
  ] as const;
  const notes = [
    ['Rubros nuevos', result.newRubros],
    ['Proveedores nuevos', result.newProveedores],
    ['Columnas que no se importan', ignored],
  ] as const;
  return (
    <>
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {counts.map(([label, count]) => (
          <div key={label}>
            <dt className="text-sm text-bata/70">{label}</dt>
            <dd className="font-mono text-2xl">{count}</dd>
          </div>
        ))}
      </dl>
      {notes.map(
        ([label, names]) =>
          names.length > 0 && (
            <p key={label} className="text-sm">
              <span className="text-bata/70">{label}:</span> {names.join(', ')}
            </p>
          ),
      )}
      {result.errors.length > 0 && (
        <div role="alert" className="space-y-2">
          <p className="font-semibold text-alerta">
            Corregí estas filas en el Excel y volvé a elegirlo. Todavía no se guardó nada.
          </p>
          <ul className="max-h-72 overflow-auto text-sm">
            {result.errors.map(({ row, message }) => (
              <li key={row}>
                <span className="font-mono">Fila {row}:</span> {message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.items.length > 0 && (
        <PriceTable
          total={result.created + result.updated + result.unchanged}
          rows={result.items.map((item) => ({
            key: item.row,
            name: item.name,
            oldPriceCents: item.oldPriceCents,
            newPriceCents: item.priceCents,
            note: ACTION_NAMES[item.action],
          }))}
        />
      )}
    </>
  );
}

export function ImportarPage() {
  const { sucursal } = useSession();
  const refresh = useRefreshCatalog();
  const preview = useMutation({
    mutationFn: async (file: File) => {
      const sheet = await readSheetFile(file);
      const body = { rows: sheet.rows };
      const path = '/productos/importar/vista-previa';
      return { sheet, result: await sendJson('POST', path, body, ImportResultSchema) };
    },
  });
  const apply = useMutation({
    mutationFn: (body: { rows: ParsedSheet['rows']; catalogVersion: number }) =>
      sendJson('POST', '/productos/importar', body, ImportResultSchema),
    onSuccess: async () => {
      preview.reset();
      await refresh();
    },
  });
  const { data } = preview;
  const changes = data ? data.result.created + data.result.updated : 0;

  return (
    <section className="space-y-4">
      <PageHeader title="Importar desde Excel" />
      <Card>
        <div className="space-y-4">
          <p className="text-bata/80">
            Si el código ya existe, se actualiza el producto; si no, se crea. Las celdas vacías no
            cambian nada. El stock se carga en <strong>{sucursal.name}</strong>.
          </p>
          <div className="flex flex-wrap gap-2">
            <a
              href="/plantilla-productos.xlsx"
              download
              className="flex min-h-12 items-center rounded-xl bg-probeta px-5 font-semibold"
            >
              Descargar plantilla
            </a>
            <label className="flex min-h-12 cursor-pointer items-center rounded-xl bg-reactivo px-5 font-semibold text-tinta focus-within:ring-2 focus-within:ring-bata">
              Elegir Excel
              <input
                type="file"
                accept=".xlsx"
                className="sr-only"
                disabled={preview.isPending || apply.isPending}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  // Permite volver a elegir el mismo archivo ya corregido.
                  event.target.value = '';
                  if (!file) return;
                  apply.reset();
                  preview.mutate(file);
                }}
              />
            </label>
          </div>
          {preview.isPending && <p>Leyendo {preview.variables.name}…</p>}
          <ErrorText error={preview.error} />
          {apply.data && (
            <p role="status" className="text-reactivo">
              Listo: {apply.data.created} nuevos y {apply.data.updated} actualizados.
            </p>
          )}
        </div>
      </Card>
      {data && (
        <Card>
          <div className="space-y-4">
            <h3 className="text-lg font-bold">{preview.variables?.name}</h3>
            <Preview result={data.result} ignored={data.sheet.ignored} />
            <ErrorText error={apply.error} />
            <div className="flex flex-wrap gap-2">
              {apply.error ? (
                <Button
                  onClick={() => {
                    apply.reset();
                    if (preview.variables) preview.mutate(preview.variables);
                  }}
                >
                  Revisar de nuevo
                </Button>
              ) : (
                data.result.errors.length === 0 &&
                changes > 0 && (
                  <Button
                    disabled={apply.isPending}
                    onClick={() =>
                      apply.mutate({
                        rows: data.sheet.rows,
                        catalogVersion: data.result.catalogVersion,
                      })
                    }
                  >
                    {apply.isPending ? 'Guardando…' : `Guardar ${changes} productos`}
                  </Button>
                )
              )}
              <Button
                variant="secondary"
                disabled={apply.isPending}
                onClick={() => preview.reset()}
              >
                Cancelar
              </Button>
            </div>
          </div>
        </Card>
      )}
    </section>
  );
}
