import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CiudadesSchema,
  ConexionMpSchema,
  MpLocationSchema,
  parseCoordinates,
  PedidoConexionSchema,
  PROVINCIAS,
  type ConexionMp,
} from '@codelabs-pos/shared';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useSession } from '../../auth/session';
import { Block, NARROW, WIDE } from '../../components/Block';
import { PageHeader } from '../../components/PageHeader';
import { Pending } from '../../components/States';
import { Badge, Button, Card, ErrorText, Field, SelectField, Warning } from '../../components/ui';
import { getJson, sendJson } from '../../lib/api';
import { readForm } from '../../lib/forms';
import { CONEXION_KEY } from '../../lib/pagos';
import { textLinkStyles } from '../../lib/styles';
import { PagosParaResolver } from './PagosParaResolver';

type Sucursal = ConexionMp['sucursales'][number];

function useOnSaved() {
  const queryClient = useQueryClient();
  return async (saved: ConexionMp) => {
    queryClient.setQueryData(CONEXION_KEY, saved);
    await queryClient.invalidateQueries({ queryKey: ['pos'] });
  };
}

/** Va a Mercado Pago en esta misma pestaña: al volver se necesita esta sesión. */
function useConnect() {
  return useMutation({
    mutationFn: () => sendJson('POST', '/pagos/mercado-pago/conectar', {}, PedidoConexionSchema),
    onSuccess: ({ url }) => window.location.assign(url),
  });
}

function Cuenta({ account, isAvailable }: Pick<ConexionMp, 'account' | 'isAvailable'>) {
  const onSaved = useOnSaved();
  const [isLeaving, setIsLeaving] = useState(false);
  const connect = useConnect();
  const disconnect = useMutation({
    mutationFn: () => sendJson('POST', '/pagos/mercado-pago/desconectar', {}, ConexionMpSchema),
    onSuccess: async (saved) => {
      setIsLeaving(false);
      await onSaved(saved);
    },
  });
  return (
    <Block title="Cuenta" className={NARROW}>
      {account ? (
        <p>
          Conectada a la cuenta <span className="font-mono">{account.mpUserId}</span>.
          {account.isTest && (
            <span className="text-alerta"> Es de prueba: no cobra de verdad.</span>
          )}
        </p>
      ) : (
        <p>
          Conectá la cuenta de Mercado Pago del comercio para cobrar con un QR que se confirma solo.
          Vas a iniciar sesión en Mercado Pago y volver acá.
        </p>
      )}
      {account?.problem && (
        <Warning isAlert>
          <p className="font-semibold">{account.problem}</p>
        </Warning>
      )}
      {!isAvailable && (
        <p className="text-alerta">
          Este sistema todavía no tiene configurado Mercado Pago. Avisale a Codelabs.
        </p>
      )}
      <ErrorText error={connect.error ?? disconnect.error} />
      {isLeaving ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="w-full">
            Las cajas vuelven a registrar el QR a mano, y no se pueden devolver pagos desde acá.
          </p>
          <Button
            variant="warning"
            disabled={disconnect.isPending}
            onClick={() => disconnect.mutate()}
          >
            Sí, desconectar
          </Button>
          <Button variant="secondary" onClick={() => setIsLeaving(false)}>
            Volver
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            variant={account && !account.problem ? 'secondary' : 'primary'}
            disabled={!isAvailable || connect.isPending || connect.isSuccess}
            onClick={() => connect.mutate()}
          >
            {account ? 'Volver a conectar' : 'Conectar Mercado Pago'}
          </Button>
          {account && (
            <Button variant="secondary" onClick={() => setIsLeaving(true)}>
              Desconectar
            </Button>
          )}
        </div>
      )}
    </Block>
  );
}

function LocationForm({ sucursal }: { sucursal: Sucursal }) {
  const { location } = sucursal;
  const onSaved = useOnSaved();
  const [provincia, setProvincia] = useState<string>(location?.state ?? '');
  const [coordinates, setCoordinates] = useState(
    location ? `${location.latitude}, ${location.longitude}` : '',
  );
  const [locationError, setLocationError] = useState<Error | null>(null);
  const cities = useQuery({
    queryKey: ['pagos', 'ciudades', provincia],
    queryFn: () =>
      getJson(
        `/pagos/mercado-pago/ciudades?provincia=${encodeURIComponent(provincia)}`,
        CiudadesSchema,
      ),
    enabled: provincia !== '',
    staleTime: Infinity,
  });
  const save = useMutation({
    mutationFn: async (input: Record<string, string>) => {
      const point = parseCoordinates(coordinates);
      if (!point) {
        throw new Error('Pegá la ubicación como la copia Google Maps: -34.6037, -58.3816');
      }
      const result = MpLocationSchema.safeParse({ ...input, ...point });
      if (!result.success) throw new Error(result.error.issues[0]?.message);
      return sendJson(
        'PUT',
        `/pagos/mercado-pago/sucursales/${sucursal.id}`,
        result.data,
        ConexionMpSchema,
      );
    },
    onSuccess: onSaved,
  });
  const readPosition = () => {
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        setCoordinates(`${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`),
      () => setLocationError(new Error('No pudimos leer la ubicación. Pegala desde Google Maps.')),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };
  const citiesId = `ciudades-${sucursal.id}`;
  return (
    <form
      className="mt-4 space-y-4"
      onSubmit={(event) => {
        const field = readForm(event);
        save.mutate({
          street: field('street'),
          number: field('number'),
          state: provincia,
          city: field('city'),
        });
      }}
    >
      <p className="text-sm text-bata-suave">
        Mercado Pago pide la dirección real: la usa para los impuestos y la muestra en su mapa.
        {sucursal.address && <> La que tenés cargada es «{sucursal.address}».</>}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Calle"
          name="street"
          maxLength={100}
          defaultValue={location?.street}
          required
        />
        <Field
          label="Altura"
          name="number"
          maxLength={10}
          defaultValue={location?.number}
          required
        />
        <SelectField
          label="Provincia"
          value={provincia}
          onChange={(event) => setProvincia(event.target.value)}
          required
        >
          <option value="" disabled>
            Elegí una
          </option>
          {Object.keys(PROVINCIAS).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </SelectField>
        <Field
          label="Ciudad o barrio"
          name="city"
          maxLength={100}
          list={citiesId}
          autoComplete="off"
          hint="Elegila de la lista: tiene que ser igual a la de Mercado Pago."
          defaultValue={location?.city}
          required
        />
        <datalist id={citiesId}>
          {cities.data?.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <Field
          label="Ubicación en el mapa"
          inputMode="text"
          autoComplete="off"
          placeholder="-34.6037, -58.3816"
          hint="En Google Maps, clic derecho sobre el local y clic en los números para copiarlos."
          value={coordinates}
          onChange={(event) => setCoordinates(event.target.value)}
          required
        />
      </div>
      <ErrorText error={locationError ?? save.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" disabled={save.isPending}>
          {save.isPending ? 'Creando en Mercado Pago…' : 'Activar el QR en esta sucursal'}
        </Button>
        <Button variant="secondary" onClick={readPosition}>
          Estoy en el local: usar mi ubicación
        </Button>
      </div>
    </form>
  );
}

function SucursalItem({ sucursal }: { sucursal: Sucursal }) {
  const { name, isReady, cajas } = sucursal;
  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">{name}</h3>
        {isReady ? (
          <Badge tone="success">QR automático activo</Badge>
        ) : (
          <Badge tone="warning">Falta la dirección</Badge>
        )}
      </div>
      {isReady ? (
        <ul className="mt-2 text-sm">
          {cajas.map((caja) => (
            <li key={caja.id}>
              {caja.name}
              {!caja.isReady && (
                <span className="text-alerta"> · se activa sola en unos segundos</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <LocationForm sucursal={sucursal} />
      )}
    </li>
  );
}

function Conexion() {
  const conexion = useQuery({
    queryKey: CONEXION_KEY,
    queryFn: () => getJson('/pagos/mercado-pago', ConexionMpSchema),
    // Una caja nueva se crea en segundo plano.
    refetchInterval: ({ state }) =>
      state.data?.account && state.data.sucursales.some(hasPendingCaja) ? 10_000 : false,
  });
  if (!conexion.data) return <Pending error={conexion.error} />;
  const { account, isAvailable, sucursales } = conexion.data;
  return (
    <div className="flex flex-wrap items-start gap-6">
      <Cuenta account={account} isAvailable={isAvailable} />
      {account && (
        <Block title="Sucursales" className={WIDE}>
          <ul className="divide-y divide-linea">
            {sucursales.map((sucursal) => (
              <SucursalItem key={sucursal.id} sucursal={sucursal} />
            ))}
          </ul>
        </Block>
      )}
    </div>
  );
}

const hasPendingCaja = ({ isReady, cajas }: Sucursal) =>
  isReady && cajas.some((caja) => !caja.isReady);

export function MercadoPagoPage() {
  const isOwner = useSession().user.role === 'DUENO';
  return (
    <section className="space-y-6">
      <PageHeader title="Mercado Pago" />
      <PagosParaResolver />
      {isOwner && <Conexion />}
    </section>
  );
}

/** Vuelta de Mercado Pago después de autorizar. */
export function AutorizarMercadoPagoPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const onSaved = useOnSaved();
  const code = params.get('code');
  const state = params.get('state');
  const authorize = useMutation({
    mutationFn: () =>
      sendJson('POST', '/pagos/mercado-pago/autorizar', { code, state }, ConexionMpSchema),
    onSuccess: async (saved) => {
      await onSaved(saved);
      // Reemplaza la dirección: el código no queda en el historial.
      await navigate('/admin/mercado-pago', { replace: true });
    },
  });
  // El código sirve una sola vez.
  const isSent = useRef(false);
  const { mutate } = authorize;
  useEffect(() => {
    if (!code || !state || isSent.current) return;
    isSent.current = true;
    mutate();
  }, [code, state, mutate]);

  const error =
    code && state ? authorize.error : new Error('No se autorizó la conexión con Mercado Pago.');
  if (!error) return <p role="status">Conectando con Mercado Pago…</p>;
  return (
    <Card>
      <ErrorText error={error} />
      <Link to="/admin/mercado-pago" replace className={textLinkStyles}>
        Volver a Mercado Pago
      </Link>
    </Card>
  );
}
