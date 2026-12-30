import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  CajaSchema,
  CierreSchema,
  dayOf,
  formatQuantity,
  ProductoPageSchema,
  ReporteProductosSchema,
  ReporteVentasSchema,
  StockNegativoSchema,
  SucursalSchema,
  type Caja,
  type ReporteVentas,
} from '@codelabs-pos/shared';
import { Link } from 'react-router';
import { useSession } from '../../auth/session';
import { Icon } from '../../components/icons';
import { PageHeader } from '../../components/PageHeader';
import { ErrorText, LinkButton } from '../../components/ui';
import { getJson } from '../../lib/api';
import { longDay, relativeMoment, shortDay } from '../../lib/dates';
import { useResumenFacturas } from '../../lib/facturacion';
import { formatPesos, plural } from '../../lib/forms';
import { medioName, usePagosParaResolver } from '../../lib/pagos';
import { periodDays } from '../../lib/periods';

const REFRESH_MS = 60_000;
const TOP_PRODUCTS = 4;
const linkStyles =
  '-my-2.5 inline-flex min-h-11 items-center self-start text-reactivo underline underline-offset-2 hover:text-exito-texto';

/** Una pantalla que queda abierta tiene que cambiar de día sola. */
function useToday(): string {
  const [today, setToday] = useState(() => dayOf(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setToday(dayOf(new Date())), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  return today;
}

const useVentas = (query: string) =>
  useQuery({
    queryKey: ['reportes', 'ventas', query],
    queryFn: () => getJson(`/reportes/ventas?${query}`, ReporteVentasSchema),
    refetchInterval: REFRESH_MS,
  });

function Block({
  title,
  link,
  className = '',
  children,
}: {
  title: string;
  link?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={`flex min-w-0 flex-col gap-4.5 rounded-2xl bg-panel p-(--aire-bloque) ${className}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-lg font-bold">{title}</h2>
        {link}
      </div>
      {children}
    </section>
  );
}
const WIDE = 'flex-[3_1_26rem]';
const NARROW = 'flex-[2_1_18.75rem]';

/** Lo que muestra un bloque mientras no tiene datos. Un error no tapa los que ya se ven. */
function Pending({ error }: { error: Error | null }) {
  return error ? <ErrorText error={error} /> : <p className="text-bata-suave">Cargando…</p>;
}

function ParaRevisar({ filter }: { filter: string }) {
  const facturas = useResumenFacturas();
  const pagos = usePagosParaResolver();
  const stock = useQuery({
    queryKey: ['reportes', 'stock-negativo', filter, 1],
    queryFn: () =>
      getJson(`/reportes/stock-negativo?${filter && `${filter}&`}page=1`, StockNegativoSchema),
    refetchInterval: REFRESH_MS,
  });
  const rejected = facturas.data?.rejectedCount ?? 0;
  const pagosCount = pagos.data?.length ?? 0;
  const { items = [], total = 0 } = stock.data ?? {};
  // Un producto puede estar en negativo en más de una sucursal.
  const products =
    items.length === total ? new Set(items.map(({ productoId }) => productoId)).size : total;

  const notices: { text: string; to: string; link: string }[] = [];
  if (facturas.data?.problem) {
    notices.push({
      text: facturas.data.problem.message,
      to: '/admin/facturacion',
      link: 'Ver Facturación',
    });
  }
  if (rejected > 0) {
    notices.push({
      text: `ARCA rechazó ${plural(rejected, 'comprobante', 'comprobantes')}.`,
      to: '/admin/facturacion',
      link: rejected === 1 ? 'Revisar el comprobante' : 'Revisar los comprobantes',
    });
  }
  if (pagosCount > 0) {
    notices.push({
      text: `${plural(pagosCount, 'pago', 'pagos')} de Mercado Pago para resolver.`,
      to: '/admin/mercado-pago',
      link: pagosCount === 1 ? 'Resolver el pago' : 'Resolver los pagos',
    });
  }
  if (products > 0) {
    notices.push({
      text: `${plural(products, 'producto', 'productos')} con stock negativo.`,
      to: '/admin/reportes',
      link: products === 1 ? 'Ver el producto' : 'Ver los productos',
    });
  }
  const error = facturas.error ?? pagos.error ?? stock.error;
  return (
    <>
      {error && (
        <div>
          <p>No pudimos comprobar si hay algo para revisar.</p>
          <ErrorText error={error} />
        </div>
      )}
      {notices.length > 0 && (
        <section
          aria-label="Para revisar"
          className="flex gap-3 rounded-xl bg-aviso px-5 py-1.5 text-aviso-texto"
        >
          <Icon name="aviso" className="mt-3 size-5 text-alerta" />
          <ul className="flex min-w-0 flex-wrap items-center gap-x-7">
            {notices.map(({ text, to, link }) => (
              <li key={text} className="flex flex-wrap items-center gap-x-1.5 py-1 sm:py-0">
                {text}
                <Link
                  to={to}
                  className="inline-flex min-h-11 items-center font-semibold text-alerta underline underline-offset-2"
                >
                  {link}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function SinProductos() {
  return (
    <Block title="Todavía no hay productos para vender">
      <p className="text-bata-suave">
        Cargalos de a uno o importá la lista completa desde un Excel. Después, ya podés vender.
      </p>
      <div className="flex flex-wrap gap-2.5">
        <LinkButton to="/admin/productos/nuevo">Nuevo producto</LinkButton>
        <LinkButton to="/admin/importar" variant="secondary">
          Importar desde Excel
        </LinkButton>
      </div>
    </Block>
  );
}

function Stat({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="flex-[1_1_9.5rem] p-(--aire-bloque)">
      <dt className="text-bata-suave">{label}</dt>
      <dd className="font-mono text-[1.625rem] leading-relaxed font-medium whitespace-nowrap">
        {value}
      </dd>
      {children}
    </div>
  );
}

function VentasDeHoy({
  data: { resumen, facturas },
  yesterdayCents,
}: {
  data: ReporteVentas;
  yesterdayCents: number | undefined;
}) {
  const { salesCount, totalCents, averageCents, voidedCount } = resumen;
  const { rejectedCount, pendingCount, testCount, noneCount } = facturas;
  const details = [
    pendingCount > 0 && plural(pendingCount, 'pendiente', 'pendientes'),
    testCount > 0 && `${testCount} de prueba`,
    noneCount > 0 && `${noneCount} sin factura`,
  ].filter((detail) => detail !== false);
  return (
    <div className="@container">
      <dl
        aria-label="Ventas de hoy"
        className="flex flex-wrap overflow-hidden rounded-2xl bg-panel text-sm"
      >
        <div className="grow-2 basis-full bg-panel-alto @min-[48rem]:basis-75 p-(--aire-bloque) text-cuerpo">
          <dt className="text-bata-media">Vendido hoy</dt>
          <dd className="font-mono text-[clamp(1.75rem,9vw,2.625rem)] leading-tight font-bold tracking-[-0.03em] whitespace-nowrap">
            {formatPesos(totalCents)}
          </dd>
          <dd className="mt-1 text-bata-media">
            Ayer:{' '}
            <span className="font-mono">
              {yesterdayCents === undefined ? '—' : formatPesos(yesterdayCents)}
            </span>
          </dd>
          {salesCount === 0 && (
            <dd className="mt-1 text-bata-media">Todavía no hubo ventas hoy.</dd>
          )}
        </div>
        <Stat label="Ventas" value={String(salesCount)}>
          {voidedCount > 0 && (
            <dd className="text-bata-suave">{plural(voidedCount, 'anulada', 'anuladas')}</dd>
          )}
        </Stat>
        <Stat
          label="Ticket promedio"
          value={averageCents === null ? '—' : formatPesos(averageCents)}
        >
          <dd className="text-bata-suave">Por venta</dd>
        </Stat>
        <Stat label="Facturadas" value={String(facturas.authorizedCount)}>
          {rejectedCount > 0 && (
            <dd className="text-alerta">{plural(rejectedCount, 'rechazada', 'rechazadas')}</dd>
          )}
          {details.map((detail) => (
            <dd key={detail} className="text-bata-suave">
              {detail}
            </dd>
          ))}
        </Stat>
      </dl>
    </div>
  );
}

/** Para una columna angosta: sin centavos y, desde el millón, "$ 1,23 M". */
function shortAmount(cents: number): string {
  const pesos = Math.round(cents / 100);
  if (pesos < 1_000_000) return formatPesos(pesos * 100);
  const millions = pesos / 1_000_000;
  return `$ ${millions.toLocaleString('es-AR', { maximumFractionDigits: millions < 100 ? 2 : 0 })} M`;
}

/** En columnas si entran los siete importes; si no, una fila por día. */
function UltimosDias({ dias, today }: { dias: ReporteVentas['dias']; today: string }) {
  const max = Math.max(1, ...dias.map(({ totalCents }) => totalCents));
  const nameOf = (day: string) => (day === today ? 'Hoy' : shortDay(day));
  const summary = dias
    .map(({ day, totalCents }) => `${nameOf(day)}, ${formatPesos(totalCents)}`)
    .join('; ');
  return (
    <div className="@container">
      <div
        role="img"
        aria-label={`Ventas por día: ${summary}`}
        className="flex flex-col gap-2.5 text-xs @min-[32rem]:grid @min-[32rem]:h-59 @min-[32rem]:grid-cols-7 @min-[32rem]:gap-2"
      >
        {dias.map(({ day, totalCents }) => (
          <div
            key={day}
            title={`${nameOf(day)}: ${formatPesos(totalCents)}`}
            style={{ '--valor': totalCents / max } as CSSProperties}
            className={`flex items-center gap-3 whitespace-nowrap @min-[32rem]:flex-col @min-[32rem]:justify-end @min-[32rem]:gap-2 ${day === today ? 'text-bata' : 'text-bata-suave'}`}
          >
            <span className="w-12 shrink-0 @min-[32rem]:order-last @min-[32rem]:w-auto">
              {nameOf(day)}
            </span>
            <span className="order-last min-w-24 text-right font-mono @min-[32rem]:hidden">
              {formatPesos(totalCents)}
            </span>
            <span className="hidden font-mono @min-[32rem]:block">{shortAmount(totalCents)}</span>
            <span className="min-w-0 flex-1 @min-[32rem]:flex @min-[32rem]:w-full @min-[32rem]:flex-none @min-[32rem]:justify-center">
              <span
                className={`block h-3 w-[max(2px,calc(var(--valor)*100%))] rounded-r-md @min-[32rem]:h-[max(2px,calc(var(--valor)*11rem))] @min-[32rem]:w-full @min-[32rem]:max-w-14 @min-[32rem]:rounded-t-md @min-[32rem]:rounded-br-none ${day === today ? 'bg-reactivo' : 'bg-barra'}`}
              />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function MediosDePago({ medios }: Pick<ReporteVentas, 'medios'>) {
  if (medios.length === 0) return <p className="text-bata-suave">Todavía no hubo cobros hoy.</p>;
  const max = Math.max(1, ...medios.map(({ totalCents }) => totalCents));
  return (
    <ul className="flex flex-col gap-4.5">
      {medios.map((medio) => (
        <li key={medioName(medio)} className="flex flex-col gap-1.75">
          <div className="flex justify-between gap-3">
            <span>{medioName(medio)}</span>
            <span className="font-mono whitespace-nowrap">{formatPesos(medio.totalCents)}</span>
          </div>
          <div aria-hidden className="h-1.5 rounded-full bg-linea">
            <div
              className="h-full rounded-full bg-barra-clara"
              style={{ width: `${(medio.totalCents / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function MasVendido({ query }: { query: string }) {
  const { data, error } = useQuery({
    queryKey: ['reportes', 'productos', query, '', 1],
    queryFn: () => getJson(`/reportes/productos?${query}&page=1`, ReporteProductosSchema),
    refetchInterval: REFRESH_MS,
  });
  if (!data) return <Pending error={error} />;
  if (data.items.length === 0) {
    return <p className="text-bata-suave">Todavía no se vendió ningún producto hoy.</p>;
  }
  const head = 'py-2 text-sm font-medium text-bata-suave';
  const number = 'py-2.75 pl-3 text-right font-mono whitespace-nowrap';
  return (
    <table className="-mt-2 w-full text-left" aria-label="Lo más vendido hoy">
      <thead>
        <tr>
          <th scope="col" className={head}>
            Producto
          </th>
          <th scope="col" className={`${head} pl-3 text-right`}>
            Unidades
          </th>
          <th scope="col" className={`${head} pl-3 text-right`}>
            Importe
          </th>
        </tr>
      </thead>
      <tbody>
        {data.items.slice(0, TOP_PRODUCTS).map(({ productoId, name, quantity, totalCents }) => (
          <tr key={productoId} className="border-t border-linea">
            <th scope="row" className="py-2.75 font-medium wrap-anywhere">
              {name}
            </th>
            <td className={number}>{formatQuantity(quantity)}</td>
            <td className={number}>{formatPesos(totalCents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const openedText = ({ openedAt, openedByName }: NonNullable<Caja['openTurno']>, today: string) =>
  `${openedByName}, desde ${relativeMoment(openedAt, today).replace('hoy a ', '')}`;

function Cajas({ sucursalId, today }: { sucursalId: string; today: string }) {
  const cajas = useQuery({
    queryKey: ['cajas'],
    queryFn: () => getJson('/cajas', CajaSchema.array()),
    refetchInterval: REFRESH_MS,
  });
  const visible = (cajas.data ?? []).filter(
    ({ isActive, sucursal }) => isActive && (!sucursalId || sucursal.id === sucursalId),
  );
  const closed = visible.filter(({ isOpen }) => !isOpen);
  const cierres = useQueries({
    queries: closed.map(({ id }) => ({
      queryKey: ['cierres', 'ultimo', id],
      queryFn: () => getJson(`/cierres?cajaId=${id}`, CierreSchema.array()),
      refetchInterval: REFRESH_MS,
    })),
  });
  if (!cajas.data) return <Pending error={cajas.error} />;

  const hasSucursales = new Set(visible.map(({ sucursal }) => sucursal.id)).size > 1;
  const detailOf = ({ id, openTurno }: Caja) => {
    if (openTurno) return openedText(openTurno, today);
    const cierre = cierres[closed.findIndex((caja) => caja.id === id)];
    const last = cierre?.data?.[0];
    if (last) return `${last.closedByName} cerró ${relativeMoment(last.closedAt, today)}`;
    if (cierre?.data) return 'Todavía no se usó';
    return cierre?.error ? 'No pudimos ver el último cierre' : 'Cargando…';
  };
  if (visible.length === 0) return <p className="text-bata-suave">No hay cajas activas.</p>;
  return (
    <ul className="flex flex-col gap-4.5">
      {visible.map((caja) => (
        <li key={caja.id} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold wrap-anywhere">
              {hasSucursales ? `${caja.sucursal.name} · ${caja.name}` : caja.name}
            </p>
            <p className="text-sm text-bata-suave">{detailOf(caja)}</p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-sm font-semibold ${caja.isOpen ? 'bg-exito text-exito-texto' : 'bg-neutro text-bata-media'}`}
          >
            {caja.isOpen ? 'Abierta' : 'Cerrada'}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function InicioPage() {
  const { comercio, canChangeSucursal, sucursal } = useSession();
  const today = useToday();
  const [chosen, setChosen] = useState('');
  const sucursales = useQuery({
    queryKey: ['sucursales'],
    queryFn: () => getJson('/sucursales', SucursalSchema.array()),
    // Con sucursal asignada solo se ve esa: no hay nada para elegir.
    enabled: canChangeSucursal,
  });

  const filter: Record<string, string> = chosen ? { sucursalId: chosen } : {};
  const queryOf = (days: { from: string; to: string }) =>
    new URLSearchParams({ ...days, ...filter }).toString();
  const todayQuery = queryOf({ from: today, to: today });
  const hoy = useVentas(todayQuery);
  const semana = useVentas(queryOf(periodDays('SEMANA', new Date(`${today}T15:00:00Z`))));
  const dias = semana.data?.dias;

  // Solo se averigua si no hay ventas: el que vende ya tiene productos.
  const productos = useQuery({
    queryKey: ['productos', 'hay-activos'],
    queryFn: () => getJson('/productos?estado=activos&page=1', ProductoPageSchema),
    enabled: dias?.every(({ salesCount }) => salesCount === 0) ?? false,
  });

  return (
    <div className="space-y-6">
      <PageHeader title={`Hoy en ${comercio.name}`} detail={longDay(today)}>
        {(sucursales.data?.length ?? 0) > 1 && (
          <label className="flex items-center gap-2.5 text-bata-suave">
            Sucursal
            <select
              className="min-h-(--alto-control) min-w-0 rounded-control border border-probeta bg-menu px-3.5 text-bata scheme-dark"
              value={chosen}
              onChange={(event) => setChosen(event.target.value)}
            >
              <option value="">Todas</option>
              {sucursales.data?.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
      </PageHeader>
      <ErrorText error={sucursales.error} />
      <ParaRevisar filter={new URLSearchParams(filter).toString()} />
      {productos.data?.total === 0 && <SinProductos />}

      {hoy.data ? (
        <VentasDeHoy data={hoy.data} yesterdayCents={dias?.at(-2)?.totalCents} />
      ) : (
        <Block title="Ventas de hoy">
          <Pending error={hoy.error} />
        </Block>
      )}
      <div className="flex flex-wrap gap-6">
        <Block
          title="Últimos 7 días"
          className={WIDE}
          link={
            <Link to="/admin/reportes" className={linkStyles}>
              Ver reportes
            </Link>
          }
        >
          {dias ? <UltimosDias dias={dias} today={today} /> : <Pending error={semana.error} />}
        </Block>
        <Block title="Cómo pagaron hoy" className={NARROW}>
          {hoy.data ? <MediosDePago medios={hoy.data.medios} /> : <Pending error={hoy.error} />}
        </Block>
      </div>
      <div className="flex flex-wrap gap-6">
        <Block title="Lo más vendido hoy" className={WIDE}>
          <MasVendido query={todayQuery} />
        </Block>
        <Block title="Cajas" className={NARROW}>
          <Cajas sucursalId={canChangeSucursal ? chosen : sucursal.id} today={today} />
          <Link to="/admin/cierres" className={linkStyles}>
            Ver los cierres de caja
          </Link>
        </Block>
      </div>
    </div>
  );
}
