import { useState, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CambioPrecioSchema,
  DEFAULT_IVA_RATE,
  formatARS,
  formatQuantity,
  IVA_RATES,
  ProductoSchema,
  StockDetailSchema,
  type CambioPrecio,
  type Producto,
} from '@codelabs-pos/shared';
import { useNavigate, useParams } from 'react-router';
import { useSession } from '../../auth/session';
import { GroupSelect } from '../../components/GroupSelect';
import { Icon } from '../../components/icons';
import { PageHeader } from '../../components/PageHeader';
import { Button, Card, ErrorText, Field, SelectField } from '../../components/ui';
import { getJson, postJson, sendJson } from '../../lib/api';
import { formatIva, useProveedores, useRubros } from '../../lib/catalogo';
import { centsToInput, formatDate, parseMoney, readForm } from '../../lib/forms';

interface FormValues {
  name: string;
  rubroId: string | null;
  proveedorId: string | null;
  costCents: number | null;
  priceCents: number;
  ivaRate: number;
  codes: string[];
}

const toValues = (producto: Producto): FormValues => ({
  name: producto.name,
  rubroId: producto.rubro?.id ?? null,
  proveedorId: producto.proveedor?.id ?? null,
  costCents: producto.costCents,
  priceCents: producto.priceCents,
  ivaRate: producto.ivaRate,
  codes: producto.codes,
});

/** Solo lo que cambió: así no se pisa, por ejemplo, un aumento aplicado mientras se editaba. */
function changedValues(before: FormValues, after: FormValues): Partial<FormValues> {
  return Object.fromEntries(
    Object.entries(after).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof FormValues]),
    ),
  );
}

function ProductoForm({ producto }: { producto?: Producto }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const rubros = useRubros();
  const proveedores = useProveedores();
  // Copia fija: una recarga en segundo plano no cambia contra qué se compara.
  const [initial, setInitial] = useState(producto);
  const [codes, setCodes] = useState(producto?.codes ?? []);
  const [code, setCode] = useState('');

  const withPendingCode = () => {
    const pending = code.trim();
    return pending && !codes.includes(pending) ? [...codes, pending] : codes;
  };
  const addCode = () => {
    setCodes(withPendingCode());
    setCode('');
  };
  const onCodeKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return;
    // El lector envía Enter: suma el código sin guardar el formulario.
    event.preventDefault();
    addCode();
  };

  const mutation = useMutation({
    mutationFn: (getData: () => object) =>
      initial
        ? sendJson('PATCH', `/productos/${initial.id}`, getData(), ProductoSchema)
        : sendJson('POST', '/productos', getData(), ProductoSchema),
    onSuccess: async (saved) => {
      setCode('');
      setCodes(saved.codes);
      if (initial) setInitial(saved);
      await queryClient.invalidateQueries({ queryKey: ['productos'] });
      if (!initial) await navigate(`/admin/productos/${saved.id}`, { replace: true });
    },
  });

  if (!rubros.data || !proveedores.data) {
    return rubros.error || proveedores.error ? (
      <ErrorText error={rubros.error ?? proveedores.error} />
    ) : (
      <p>Cargando…</p>
    );
  }
  const selectable = <T extends { id: string; isActive: boolean }>(groups: T[], current?: string) =>
    groups.filter((group) => group.isActive || group.id === current);

  return (
    <form
      className="space-y-4"
      onChange={() => mutation.isSuccess && mutation.reset()}
      onSubmit={(event) => {
        const field = readForm(event);
        mutation.mutate(() => {
          const cost = field('cost');
          const values: FormValues = {
            name: field('name'),
            rubroId: field('rubroId') || null,
            proveedorId: field('proveedorId') || null,
            costCents: cost ? parseMoney(cost, 'Costo') : null,
            priceCents: parseMoney(field('price'), 'Precio'),
            ivaRate: Number(field('ivaRate')),
            codes: withPendingCode(),
          };
          return initial ? changedValues(toValues(initial), values) : values;
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Nombre"
          name="name"
          defaultValue={initial?.name}
          maxLength={120}
          required
          autoFocus={!initial}
        />
        <Field
          label="Precio de venta"
          name="price"
          inputMode="decimal"
          autoComplete="off"
          defaultValue={initial && centsToInput(initial.priceCents)}
          required
        />
        <GroupSelect
          label="Rubro"
          name="rubroId"
          emptyLabel="Sin rubro"
          groups={selectable(rubros.data, initial?.rubro?.id)}
          defaultValue={initial?.rubro?.id ?? ''}
        />
        <GroupSelect
          label="Proveedor"
          name="proveedorId"
          emptyLabel="Sin proveedor"
          groups={selectable(proveedores.data, initial?.proveedor?.id)}
          defaultValue={initial?.proveedor?.id ?? ''}
        />
        <Field
          label="Costo (opcional)"
          name="cost"
          inputMode="decimal"
          autoComplete="off"
          hint="Los cajeros no lo ven"
          defaultValue={initial?.costCents == null ? '' : centsToInput(initial.costCents)}
        />
        <SelectField label="IVA" name="ivaRate" defaultValue={initial?.ivaRate ?? DEFAULT_IVA_RATE}>
          {IVA_RATES.map((rate) => (
            <option key={rate} value={rate}>
              {formatIva(rate)}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="space-y-2">
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Field
              label="Agregar código de barras"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              onKeyDown={onCodeKeyDown}
              maxLength={50}
              autoComplete="off"
              placeholder="Escaneá o escribí el código"
            />
          </div>
          <Button variant="secondary" onClick={addCode}>
            Agregar
          </Button>
        </div>
        {codes.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {codes.map((item) => (
              <li key={item}>
                <Button
                  variant="secondary"
                  className="flex items-center gap-3 font-mono"
                  aria-label={`Quitar el código ${item}`}
                  onClick={() => {
                    mutation.reset();
                    setCodes(codes.filter((other) => other !== item));
                  }}
                >
                  {item}
                  <Icon name="cerrar" className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ErrorText error={mutation.error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={mutation.isPending}>
          Guardar
        </Button>
        {initial && (
          <Button
            variant="warning"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate(() => ({ isActive: !initial.isActive }))}
          >
            {initial.isActive ? 'Desactivar' : 'Activar'}
          </Button>
        )}
        {mutation.isSuccess && (
          <p role="status" className="text-reactivo">
            Guardado
          </p>
        )}
      </div>
    </form>
  );
}

function StockCard({ productoId }: { productoId: string }) {
  const { sucursal } = useSession();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState('SUMAR');
  const stock = useQuery({
    queryKey: ['productos', 'stock', productoId],
    queryFn: () => getJson(`/productos/${productoId}/stock`, StockDetailSchema),
  });
  const mutation = useMutation({
    mutationFn: ({ body }: { body: object; form: HTMLFormElement }) =>
      postJson(`/productos/${productoId}/stock`, body),
    onSuccess: async (_, { form }) => {
      form.reset();
      await queryClient.invalidateQueries({ queryKey: ['productos'] });
    },
  });

  return (
    <Card>
      <h3 className="mb-4 text-lg font-bold">Stock</h3>
      <ErrorText error={stock.error} />
      {stock.data && (
        <div className="space-y-4">
          <ul className="flex flex-wrap gap-x-8 gap-y-2">
            {stock.data.sucursales.map(({ sucursalId, sucursalName, quantity }) => (
              <li key={sucursalId}>
                <span className="text-sm text-bata/70">{sucursalName}</span>
                <span
                  className={`block font-mono text-2xl ${quantity.startsWith('-') ? 'text-alerta' : ''}`}
                >
                  {formatQuantity(quantity)}
                </span>
              </li>
            ))}
          </ul>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              const field = readForm(event);
              mutation.mutate({
                form: event.currentTarget,
                body: {
                  sucursalId: field('sucursalId'),
                  mode,
                  quantity: field('quantity'),
                  reason: field('reason'),
                },
              });
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <SelectField label="Sucursal" name="sucursalId" defaultValue={sucursal.id}>
                {stock.data.sucursales.map(({ sucursalId, sucursalName }) => (
                  <option key={sucursalId} value={sucursalId}>
                    {sucursalName}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Ajuste"
                value={mode}
                onChange={(event) => setMode(event.target.value)}
              >
                <option value="SUMAR">Sumar o restar</option>
                <option value="CONTAR">Cantidad contada</option>
              </SelectField>
              <Field
                label="Cantidad"
                name="quantity"
                autoComplete="off"
                hint={mode === 'SUMAR' ? 'Con - adelante, resta' : 'Reemplaza la actual'}
                required
              />
              <Field
                label="Motivo"
                name="reason"
                placeholder="Compra, rotura, recuento…"
                maxLength={160}
                required
              />
            </div>
            <ErrorText error={mutation.error} />
            <Button type="submit" disabled={mutation.isPending}>
              Ajustar stock
            </Button>
          </form>
          {stock.data.movements.length > 0 && (
            <ul className="max-h-72 divide-y divide-probeta/60 overflow-auto text-sm">
              {stock.data.movements.map((movement) => (
                <li key={movement.id} className="flex flex-wrap justify-between gap-x-4 py-2">
                  <span>
                    {movement.reason}
                    <span className="block text-bata/60">
                      {formatDate(movement.createdAt)} · {movement.userName} ·{' '}
                      {movement.sucursalName}
                    </span>
                  </span>
                  <span className="text-right font-mono">
                    {movement.delta.startsWith('-') ? '' : '+'}
                    {formatQuantity(movement.delta)}
                    <span className="block text-bata/60">
                      Quedó en {formatQuantity(movement.balance)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

const ORIGIN_NAMES: Record<CambioPrecio['origin'], string> = {
  MANUAL: 'Cambio manual',
  IMPORTACION: 'Importación de Excel',
  AUMENTO: 'Aumento masivo',
};

function PriceHistoryCard({ productoId }: { productoId: string }) {
  const history = useQuery({
    queryKey: ['productos', 'precios', productoId],
    queryFn: () => getJson(`/productos/${productoId}/precios`, CambioPrecioSchema.array()),
  });
  return (
    <Card>
      <h3 className="mb-4 text-lg font-bold">Historial de precios</h3>
      <ErrorText error={history.error} />
      {history.data?.length === 0 && (
        <p className="text-sm text-bata/70">El precio no cambió desde que se cargó.</p>
      )}
      <ul className="max-h-72 divide-y divide-probeta/60 overflow-auto text-sm">
        {history.data?.map((change) => (
          <li key={change.id} className="flex flex-wrap justify-between gap-x-4 py-2">
            <span>
              {ORIGIN_NAMES[change.origin]}
              <span className="block text-bata/60">
                {formatDate(change.createdAt)} · {change.userName}
              </span>
            </span>
            <span className="font-mono">
              {formatARS(change.oldPriceCents)} a {formatARS(change.newPriceCents)}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const BACK = { to: '/admin/productos', label: 'Volver a Productos' };

function ProductoDetail({ id }: { id: string }) {
  const producto = useQuery({
    queryKey: ['productos', 'detail', id],
    queryFn: () => getJson(`/productos/${id}`, ProductoSchema),
  });
  if (!producto.data) {
    return (
      <>
        <PageHeader title="Producto" back={BACK} />
        {producto.error ? <ErrorText error={producto.error} /> : <p>Cargando…</p>}
      </>
    );
  }
  return (
    <>
      <PageHeader
        title={producto.data.name}
        detail={!producto.data.isActive && <span className="text-alerta">Desactivado</span>}
        back={BACK}
      />
      <Card>
        <ProductoForm producto={producto.data} />
      </Card>
      <StockCard productoId={id} />
      <PriceHistoryCard productoId={id} />
    </>
  );
}

export function ProductoPage() {
  const { id = 'nuevo' } = useParams();
  return (
    <section className="space-y-4">
      {id === 'nuevo' ? (
        <>
          <PageHeader title="Nuevo producto" back={BACK} />
          <Card>
            <ProductoForm />
          </Card>
        </>
      ) : (
        <ProductoDetail key={id} id={id} />
      )}
    </section>
  );
}
