import { useState, type KeyboardEvent, type ReactNode } from 'react';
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
import { Block, NARROW, WIDE } from '../../components/Block';
import { DataTable } from '../../components/DataTable';
import { GroupSelect } from '../../components/GroupSelect';
import { PageHeader } from '../../components/PageHeader';
import { Pending } from '../../components/States';
import { Button, ErrorText, Field, SelectField } from '../../components/ui';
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

const BACK = { to: '/admin/productos', label: 'Volver a Productos' };
const FORM_ID = 'producto';

/** El encabezado va acá porque "Guardar" está arriba. `children` queda en la otra columna. */
function ProductoForm({ producto, children }: { producto?: Producto; children?: ReactNode }) {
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

  const isReady = Boolean(rubros.data && proveedores.data);
  const selectable = <T extends { id: string; isActive: boolean }>(groups: T[], current?: string) =>
    groups.filter((group) => group.isActive || group.id === current);

  return (
    <>
      <PageHeader
        title={initial?.name ?? 'Nuevo producto'}
        detail={initial?.isActive === false && <span className="text-alerta">Desactivado</span>}
        back={BACK}
      >
        {mutation.isSuccess && (
          <p role="status" className="text-reactivo">
            Guardado
          </p>
        )}
        {initial && (
          <Button
            variant="warning"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate(() => ({ isActive: !initial.isActive }))}
          >
            {initial.isActive ? 'Desactivar' : 'Activar'}
          </Button>
        )}
        <Button type="submit" form={FORM_ID} disabled={!isReady || mutation.isPending}>
          {initial ? 'Guardar cambios' : 'Guardar'}
        </Button>
      </PageHeader>
      <ErrorText error={mutation.error} />
      <div className="flex flex-wrap items-start gap-6">
        {rubros.data && proveedores.data ? (
          <form
            id={FORM_ID}
            className={`min-w-0 space-y-6 ${initial ? WIDE : 'w-full max-w-3xl'}`}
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
            <Block title="Datos del producto">
              <Field
                label="Nombre"
                name="name"
                defaultValue={initial?.name}
                maxLength={120}
                required
                autoFocus={!initial}
              />
              <div className="grid gap-4 sm:grid-cols-2">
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
              </div>
            </Block>
            <Block title="Precio">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field
                  label="Precio de venta"
                  name="price"
                  inputMode="decimal"
                  autoComplete="off"
                  className="font-mono text-lg font-bold"
                  defaultValue={initial && centsToInput(initial.priceCents)}
                  required
                />
                <Field
                  label="Costo (opcional)"
                  name="cost"
                  inputMode="decimal"
                  autoComplete="off"
                  className="font-mono"
                  hint="Los cajeros no lo ven"
                  defaultValue={initial?.costCents == null ? '' : centsToInput(initial.costCents)}
                />
                <SelectField
                  label="IVA"
                  name="ivaRate"
                  defaultValue={initial?.ivaRate ?? DEFAULT_IVA_RATE}
                >
                  {IVA_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {formatIva(rate)}
                    </option>
                  ))}
                </SelectField>
              </div>
            </Block>
            <Block title="Códigos de barras">
              {codes.length > 0 && (
                <ul className="space-y-2">
                  {codes.map((item) => (
                    <li
                      key={item}
                      className="flex items-center justify-between gap-3 rounded-control bg-tabla p-1 pl-3.5"
                    >
                      <span className="min-w-0 font-mono text-base wrap-anywhere">{item}</span>
                      <button
                        type="button"
                        className="min-h-11 shrink-0 rounded-control px-3.5 font-semibold text-bata-media hover:text-bata"
                        aria-label={`Quitar el código ${item}`}
                        onClick={() => {
                          mutation.reset();
                          setCodes(codes.filter((other) => other !== item));
                        }}
                      >
                        Quitar
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-end gap-2.5">
                <div className="min-w-0 flex-1">
                  <Field
                    label={codes.length > 0 ? 'Agregar otro código' : 'Agregar un código'}
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    onKeyDown={onCodeKeyDown}
                    maxLength={50}
                    autoComplete="off"
                    placeholder="Escanealo o escribilo"
                  />
                </div>
                <Button variant="secondary" onClick={addCode}>
                  Agregar
                </Button>
              </div>
            </Block>
          </form>
        ) : (
          <div className={WIDE}>
            <Pending error={rubros.error ?? proveedores.error} />
          </div>
        )}
        {children && <div className={`min-w-0 space-y-6 ${NARROW}`}>{children}</div>}
      </div>
    </>
  );
}

function StockBlock({ productoId }: { productoId: string }) {
  const session = useSession();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState('SUMAR');
  const [sucursalId, setSucursalId] = useState(session.sucursal.id);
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
  if (!stock.data) {
    return (
      <Block title="Stock">
        <Pending error={stock.error} />
      </Block>
    );
  }

  const { sucursales, movements } = stock.data;
  const chosen = sucursales.find((item) => item.sucursalId === sucursalId) ?? sucursales[0];
  const others = sucursales.filter((item) => item !== chosen);
  const colorOf = (quantity: string) => (quantity.startsWith('-') ? 'text-alerta' : '');
  return (
    <Block title={chosen ? `Stock en ${chosen.sucursalName}` : 'Stock'}>
      {chosen && (
        <p
          className={`font-mono text-[2.375rem] leading-none font-bold ${colorOf(chosen.quantity)}`}
        >
          {formatQuantity(chosen.quantity)}
        </p>
      )}
      {others.length > 0 && (
        <ul aria-label="Stock en otras sucursales" className="space-y-1 text-bata-suave">
          {others.map((item) => (
            <li key={item.sucursalId} className="flex justify-between gap-3">
              {item.sucursalName}
              <span className={`font-mono ${colorOf(item.quantity)}`}>
                {formatQuantity(item.quantity)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className="space-y-4"
        onSubmit={(event) => {
          const field = readForm(event);
          mutation.mutate({
            form: event.currentTarget,
            body: {
              sucursalId: chosen?.sucursalId,
              mode,
              quantity: field('quantity'),
              reason: field('reason'),
            },
          });
        }}
      >
        {others.length > 0 && (
          <SelectField
            label="Sucursal"
            value={chosen?.sucursalId}
            onChange={(event) => setSucursalId(event.target.value)}
          >
            {sucursales.map((item) => (
              <option key={item.sucursalId} value={item.sucursalId}>
                {item.sucursalName}
              </option>
            ))}
          </SelectField>
        )}
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label="Ajuste"
            value={mode}
            onChange={(event) => setMode(event.target.value)}
          >
            <option value="SUMAR">Sumar o restar</option>
            <option value="CONTAR">Contar</option>
          </SelectField>
          <Field
            label="Cantidad"
            name="quantity"
            autoComplete="off"
            className="font-mono"
            hint={mode === 'SUMAR' ? 'Con - adelante, resta' : 'Reemplaza la actual'}
            required
          />
        </div>
        <Field
          label="Motivo"
          name="reason"
          placeholder="Compra, rotura, conteo"
          maxLength={160}
          required
        />
        <ErrorText error={mutation.error} />
        <Button
          type="submit"
          variant="secondary"
          className="w-full"
          disabled={mutation.isPending || !chosen}
        >
          Ajustar el stock
        </Button>
      </form>
      {movements.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium text-bata-suave">Movimientos</h3>
          <ul className="max-h-72 divide-y divide-linea overflow-auto text-sm scheme-dark">
            {movements.map((movement) => (
              <li key={movement.id} className="flex justify-between gap-4 py-2.5">
                <span className="min-w-0 wrap-anywhere">
                  {movement.reason}
                  <span className="block text-bata-suave">
                    {formatDate(movement.createdAt)} · {movement.userName} · {movement.sucursalName}
                  </span>
                </span>
                <span className="shrink-0 text-right font-mono">
                  {movement.delta.startsWith('-') ? '' : '+'}
                  {formatQuantity(movement.delta)}
                  <span className="block text-bata-suave">
                    Quedó en {formatQuantity(movement.balance)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Block>
  );
}

const ORIGIN_NAMES: Record<CambioPrecio['origin'], string> = {
  MANUAL: 'Cambio manual',
  IMPORTACION: 'Importación',
  AUMENTO: 'Aumento',
};

function PriceHistoryBlock({ productoId }: { productoId: string }) {
  const history = useQuery({
    queryKey: ['productos', 'precios', productoId],
    queryFn: () => getJson(`/productos/${productoId}/precios`, CambioPrecioSchema.array()),
  });
  return (
    <Block title="Historial de precios">
      {!history.data && <Pending error={history.error} />}
      {history.data?.length === 0 && (
        <p className="text-bata-suave">El precio no cambió desde que se cargó.</p>
      )}
      {history.data && history.data.length > 0 && (
        <DataTable
          label="Historial de precios"
          columns={[{ label: 'Cambio' }, { label: 'Precio', isNumber: true }]}
          rows={history.data.map((change) => ({
            key: change.id,
            cells: [
              <>
                {ORIGIN_NAMES[change.origin]}
                <span className="block text-sm text-bata-suave">
                  {formatDate(change.createdAt)} · {change.userName}
                </span>
              </>,
              <>
                {formatARS(change.newPriceCents)}
                <span className="block text-sm text-bata-suave">
                  Antes {formatARS(change.oldPriceCents)}
                </span>
              </>,
            ],
          }))}
        />
      )}
    </Block>
  );
}

function ProductoDetail({ id }: { id: string }) {
  const producto = useQuery({
    queryKey: ['productos', 'detail', id],
    queryFn: () => getJson(`/productos/${id}`, ProductoSchema),
  });
  if (!producto.data) {
    return (
      <>
        <PageHeader title="Producto" back={BACK} />
        <Pending error={producto.error} />
      </>
    );
  }
  return (
    <ProductoForm producto={producto.data}>
      <StockBlock productoId={id} />
      <PriceHistoryBlock productoId={id} />
    </ProductoForm>
  );
}

export function ProductoPage() {
  const { id = 'nuevo' } = useParams();
  return (
    <div className="space-y-5">
      {id === 'nuevo' ? <ProductoForm /> : <ProductoDetail key={id} id={id} />}
    </div>
  );
}
