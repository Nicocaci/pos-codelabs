import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CONDICION_IVA_NAMES,
  FacturacionSchema,
  formatCuit,
  PedidoCertificadoSchema,
  PruebaArcaSchema,
  SucursalSchema,
  type AmbienteArca,
  type Facturacion,
} from '@codelabs-pos/shared';
import { Link, Navigate } from 'react-router';
import { useSession } from '../../auth/session';
import { Button, Card, ErrorText, Field, SelectField } from '../../components/ui';
import { getJson, sendJson } from '../../lib/api';
import { formatDate, readForm } from '../../lib/forms';

const KEY = ['facturacion'];

function useOnSaved() {
  const queryClient = useQueryClient();
  return async (saved: Facturacion) => {
    queryClient.setQueryData(KEY, saved);
    await Promise.all(
      ['pos', 'facturas'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
    );
  };
}

function DatosForm({ datos }: { datos: Facturacion['datos'] }) {
  const onSuccess = useOnSaved();
  const [environment, setEnvironment] = useState<string>(datos?.environment ?? 'HOMOLOGACION');
  const save = useMutation({
    mutationFn: (data: object) => sendJson('PUT', '/facturacion/datos', data, FacturacionSchema),
    onSuccess,
  });
  const changesEnvironment = datos !== null && environment !== datos.environment;
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        const field = readForm(event);
        save.mutate({
          cuit: field('cuit'),
          legalName: field('legalName'),
          ivaCondition: field('ivaCondition'),
          grossIncome: field('grossIncome'),
          activityStart: field('activityStart'),
          environment,
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="CUIT"
          name="cuit"
          inputMode="numeric"
          defaultValue={datos ? formatCuit(datos.cuit) : ''}
          required
        />
        <Field
          label="Razón social"
          name="legalName"
          maxLength={120}
          defaultValue={datos?.legalName}
          required
        />
        <SelectField
          label="Condición frente al IVA"
          name="ivaCondition"
          defaultValue={datos?.ivaCondition ?? ''}
          required
        >
          <option value="" disabled>
            Elegí una
          </option>
          {Object.entries(CONDICION_IVA_NAMES).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </SelectField>
        <Field
          label="Ingresos brutos"
          name="grossIncome"
          maxLength={40}
          hint="Número de inscripción, o «Exento»."
          defaultValue={datos?.grossIncome}
          required
        />
        <Field
          label="Inicio de actividades"
          name="activityStart"
          type="date"
          defaultValue={datos?.activityStart}
          required
        />
        <SelectField
          label="Ambiente"
          value={environment}
          onChange={(event) => setEnvironment(event.target.value)}
        >
          <option value="HOMOLOGACION">Prueba (sin valor fiscal)</option>
          <option value="PRODUCCION">Producción (facturas reales)</option>
        </SelectField>
      </div>
      {changesEnvironment && (
        <p role="alert" className="rounded-xl bg-alerta px-4 py-3 font-semibold text-tinta">
          {environment === 'PRODUCCION'
            ? 'Las facturas van a ser reales. '
            : 'Las ventas dejan de tener factura real. '}
          Al guardar se apaga la facturación hasta que la actives de nuevo.
        </p>
      )}
      <ErrorText error={save.error} />
      {save.isSuccess && !changesEnvironment && <p role="status">Guardado.</p>}
      <Button
        type="submit"
        variant={changesEnvironment ? 'warning' : 'primary'}
        disabled={save.isPending}
      >
        {changesEnvironment ? 'Cambiar de ambiente' : 'Guardar'}
      </Button>
    </form>
  );
}

function PuntosDeVenta() {
  const sucursales = useQuery({
    queryKey: ['sucursales'],
    queryFn: () => getJson('/sucursales', SucursalSchema.array()),
  });
  return (
    <div className="space-y-3">
      <p className="text-sm text-bata/80">
        Cada sucursal necesita un punto de venta de ARCA para web services. No sirve uno que ya uses
        en la página de ARCA o en otro sistema.
      </p>
      <ErrorText error={sucursales.error} />
      <ul className="space-y-1">
        {sucursales.data
          ?.filter(({ isActive }) => isActive)
          .map(({ id, name, salesPoint, address }) => (
            <li key={id}>
              {name}:{' '}
              {salesPoint === null ? (
                <span className="text-alerta">sin punto de venta, no factura</span>
              ) : (
                <span className="font-mono">{salesPoint}</span>
              )}
              {!address && <span className="text-alerta"> · falta la dirección</span>}
            </li>
          ))}
      </ul>
      <Link to="/admin/sucursales" className="inline-flex min-h-12 items-center underline">
        Editar las sucursales
      </Link>
    </div>
  );
}

const STEPS: Record<AmbienteArca, string[]> = {
  HOMOLOGACION: [
    'Entrá a ARCA con la clave fiscal de la persona dueña del CUIT de arriba y adherí el servicio WSASS (certificados de homologación) en el Administrador de Relaciones.',
    'En WSASS elegí «Nuevo Certificado», poné un alias y pegá el pedido completo.',
    'Copiá el certificado que te muestra ARCA y pegalo acá abajo.',
    'En WSASS creá también la autorización de ese alias para el servicio «wsfe».',
  ],
  PRODUCCION: [
    'Entrá a ARCA con clave fiscal y abrí «Administración de Certificados Digitales».',
    'Creá un alias, subí el archivo del pedido y descargá el certificado.',
    'Cargá el certificado acá abajo.',
    'En el Administrador de Relaciones, autorizá ese alias para el servicio de Facturación Electrónica.',
  ],
};

const textareaStyles =
  'w-full rounded-xl border border-probeta bg-tinta p-3 font-mono text-xs outline-none focus:border-reactivo';

function Certificado({
  certificate,
  hasPendingRequest,
  environment,
}: Pick<Facturacion, 'certificate' | 'hasPendingRequest'> & { environment: AmbienteArca }) {
  const onSaved = useOnSaved();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const pedido = useMutation({
    mutationFn: () =>
      sendJson('POST', '/facturacion/certificado/pedido', {}, PedidoCertificadoSchema),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
  const upload = useMutation({
    mutationFn: () =>
      sendJson('POST', '/facturacion/certificado', { certificate: text }, FacturacionSchema),
    onSuccess: async (saved) => {
      setText('');
      pedido.reset();
      await onSaved(saved);
    },
  });
  const requestLabel = hasPendingRequest
    ? 'Ver el pedido en curso'
    : certificate
      ? 'Generar un pedido para renovarlo'
      : 'Generar el pedido';
  return (
    <div className="space-y-4">
      <p>
        {certificate ? (
          <>Certificado cargado. Vence el {formatDate(certificate.expiresAt)}.</>
        ) : (
          <span className="text-alerta">Todavía no hay un certificado para este ambiente.</span>
        )}
      </p>
      <Button variant="secondary" disabled={pedido.isPending} onClick={() => pedido.mutate()}>
        {requestLabel}
      </Button>
      <ErrorText error={pedido.error} />
      {pedido.data && (
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-sm text-bata/80">Pedido de certificado</span>
            <textarea
              readOnly
              rows={6}
              className={textareaStyles}
              value={pedido.data.csr}
              onFocus={(event) => event.target.select()}
            />
          </label>
          <a
            className="inline-flex min-h-12 items-center rounded-xl bg-probeta px-5 font-semibold"
            download={pedido.data.fileName}
            href={`data:application/pkcs10,${encodeURIComponent(pedido.data.csr)}`}
          >
            Descargar el pedido
          </a>
        </div>
      )}
      {(hasPendingRequest || !certificate) && (
        <ol className="list-decimal space-y-1 pl-5 text-sm text-bata/80">
          {STEPS[environment].map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      {hasPendingRequest && (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            upload.mutate();
          }}
        >
          <label className="block">
            <span className="mb-1 block text-sm text-bata/80">Certificado de ARCA</span>
            <textarea
              rows={4}
              className={textareaStyles}
              placeholder="-----BEGIN CERTIFICATE-----"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <label className="block text-sm text-bata/80">
            O elegí el archivo{' '}
            <input
              type="file"
              className="file:mr-3 file:min-h-12 file:cursor-pointer file:rounded-xl file:bg-probeta file:px-5 file:font-semibold file:text-bata"
              accept=".crt,.pem,.cer"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void file.text().then(setText);
              }}
            />
          </label>
          <ErrorText error={upload.error} />
          <Button type="submit" disabled={upload.isPending || !text.trim()}>
            Cargar el certificado
          </Button>
        </form>
      )}
    </div>
  );
}

function Activacion({ isEnabled }: { isEnabled: boolean }) {
  const onSaved = useOnSaved();
  const queryClient = useQueryClient();
  const test = useMutation({
    mutationFn: () => sendJson('POST', '/facturacion/probar', {}, PruebaArcaSchema),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['facturas'] }),
  });
  const toggle = useMutation({
    mutationFn: () =>
      sendJson('PUT', '/facturacion/estado', { isEnabled: !isEnabled }, FacturacionSchema),
    onSuccess: onSaved,
  });
  return (
    <div className="space-y-4">
      <p>
        {isEnabled
          ? 'La facturación está activa: cada venta nueva sale con su factura.'
          : 'La facturación está apagada: las ventas salen sin factura.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={test.isPending} onClick={() => test.mutate()}>
          {test.isPending ? 'Probando…' : 'Probar la conexión'}
        </Button>
        <Button
          variant={isEnabled ? 'warning' : 'primary'}
          disabled={toggle.isPending}
          onClick={() => toggle.mutate()}
        >
          {isEnabled ? 'Apagar la facturación' : 'Activar la facturación'}
        </Button>
      </div>
      <ErrorText error={test.error} />
      <ErrorText error={toggle.error} />
      {test.data && (
        <div role="status">
          <p className="font-semibold text-reactivo">ARCA aceptó la conexión.</p>
          {test.data.map(({ sucursalName, salesPoint, lastNumber }) => (
            <p key={salesPoint} className="text-sm">
              {sucursalName}, punto de venta {salesPoint}:{' '}
              {lastNumber === 0 ? 'todavía sin facturas' : `última factura N.º ${lastNumber}`}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <h3 className="mb-4 font-bold">{title}</h3>
      {children}
    </Card>
  );
}

export function FacturacionPage() {
  const isOwner = useSession().user.role === 'DUENO';
  const facturacion = useQuery({
    queryKey: KEY,
    queryFn: () => getJson('/facturacion', FacturacionSchema),
    enabled: isOwner,
  });
  if (!isOwner) return <Navigate to="/admin/facturacion" replace />;
  if (!facturacion.data) {
    return facturacion.error ? <ErrorText error={facturacion.error} /> : <p>Cargando…</p>;
  }
  const { datos, certificate, hasPendingRequest, isEnabled } = facturacion.data;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-xl font-bold">Configuración de facturación</h2>
        <Link to="/admin/facturacion" className="flex min-h-12 items-center underline">
          Ver los comprobantes
        </Link>
      </div>
      <Step title="1. Datos fiscales">
        <DatosForm datos={datos} />
      </Step>
      {datos && (
        <>
          <Step title="2. Puntos de venta">
            <PuntosDeVenta />
          </Step>
          <Step title="3. Certificado de ARCA">
            <Certificado
              // Cada ambiente tiene el suyo.
              key={datos.environment}
              environment={datos.environment}
              certificate={certificate}
              hasPendingRequest={hasPendingRequest}
            />
          </Step>
          <Step title="4. Probar y activar">
            <Activacion isEnabled={isEnabled} />
          </Step>
        </>
      )}
    </section>
  );
}
