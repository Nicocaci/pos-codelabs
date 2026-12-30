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
import { Block } from '../../components/Block';
import { PageHeader } from '../../components/PageHeader';
import { Pending } from '../../components/States';
import { Button, ErrorText, Field, SelectField, Warning } from '../../components/ui';
import { getJson, sendJson } from '../../lib/api';
import { formatDate, readForm } from '../../lib/forms';
import { linkButtonStyles, textareaStyles, textLinkStyles } from '../../lib/styles';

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

const TITLE = 'Configuración de facturación';
const BACK = { to: '/admin/facturacion', label: 'Volver a Facturación' };
const HALF = 'flex-[1_1_24rem]';
const FORM_ID = 'datos-fiscales';

/** El encabezado va acá porque "Guardar" está arriba. `below` y `aside` son los pasos siguientes. */
function DatosForm({
  datos,
  below,
  aside,
}: {
  datos: Facturacion['datos'];
  below: ReactNode;
  aside: ReactNode;
}) {
  const onSuccess = useOnSaved();
  const [environment, setEnvironment] = useState<string>(datos?.environment ?? 'HOMOLOGACION');
  const save = useMutation({
    mutationFn: (data: object) => sendJson('PUT', '/facturacion/datos', data, FacturacionSchema),
    onSuccess,
  });
  const changesEnvironment = datos !== null && environment !== datos.environment;
  return (
    <>
      <PageHeader title={TITLE} back={BACK}>
        {save.isSuccess && !changesEnvironment && (
          <p role="status" className="text-reactivo">
            Guardado
          </p>
        )}
        <Button
          type="submit"
          form={FORM_ID}
          variant={changesEnvironment ? 'warning' : 'primary'}
          disabled={save.isPending}
        >
          {changesEnvironment ? 'Cambiar de ambiente' : 'Guardar'}
        </Button>
      </PageHeader>
      <ErrorText error={save.error} />
      <div className="flex flex-wrap items-start gap-6">
        <div className={`min-w-0 space-y-6 ${HALF}`}>
          <Block title="1. Datos fiscales">
            <form
              id={FORM_ID}
              className="space-y-4"
              onChange={() => save.isSuccess && save.reset()}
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
                <Warning isAlert>
                  <p className="font-semibold">
                    {environment === 'PRODUCCION'
                      ? 'Las facturas van a ser reales. '
                      : 'Las ventas dejan de tener factura real. '}
                    Al guardar se apaga la facturación hasta que la actives de nuevo.
                  </p>
                </Warning>
              )}
            </form>
          </Block>
          {below}
        </div>
        {aside && <div className={`min-w-0 space-y-6 ${HALF}`}>{aside}</div>}
      </div>
    </>
  );
}

function PuntosDeVenta() {
  const sucursales = useQuery({
    queryKey: ['sucursales'],
    queryFn: () => getJson('/sucursales', SucursalSchema.array()),
  });
  return (
    <div className="space-y-3">
      <p className="text-sm text-bata-suave">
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
      <Link to="/admin/sucursales" className={textLinkStyles}>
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
            <span className="mb-1.5 block text-sm text-bata-media">Pedido de certificado</span>
            <textarea
              readOnly
              rows={6}
              className={textareaStyles}
              value={pedido.data.csr}
              onFocus={(event) => event.target.select()}
            />
          </label>
          <a
            className={linkButtonStyles('secondary')}
            download={pedido.data.fileName}
            href={`data:application/pkcs10,${encodeURIComponent(pedido.data.csr)}`}
          >
            Descargar el pedido
          </a>
        </div>
      )}
      {(hasPendingRequest || !certificate) && (
        <ol className="list-decimal space-y-1 pl-5 text-sm text-bata-suave">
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
            <span className="mb-1.5 block text-sm text-bata-media">Certificado de ARCA</span>
            <textarea
              rows={4}
              className={textareaStyles}
              placeholder="-----BEGIN CERTIFICATE-----"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <label className="block text-sm text-bata-suave">
            O elegí el archivo{' '}
            <input
              type="file"
              className="mt-1.5 block max-w-full file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-control file:border file:border-solid file:border-probeta file:bg-transparent file:px-4.5 file:font-semibold file:text-bata"
              accept=".crt,.pem,.cer"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void file.text().then(setText);
              }}
            />
          </label>
          <ErrorText error={upload.error} />
          <Button type="submit" variant="secondary" disabled={upload.isPending || !text.trim()}>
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
          variant={isEnabled ? 'warning' : 'secondary'}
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

export function FacturacionPage() {
  const isOwner = useSession().user.role === 'DUENO';
  const facturacion = useQuery({
    queryKey: KEY,
    queryFn: () => getJson('/facturacion', FacturacionSchema),
    enabled: isOwner,
  });
  if (!isOwner) return <Navigate to="/admin/facturacion" replace />;
  if (!facturacion.data) {
    return (
      <>
        <PageHeader title={TITLE} back={BACK} />
        <Pending error={facturacion.error} />
      </>
    );
  }
  const { datos, certificate, hasPendingRequest, isEnabled } = facturacion.data;
  return (
    <div className="space-y-5">
      <DatosForm
        datos={datos}
        below={
          datos && (
            <Block title="2. Puntos de venta">
              <PuntosDeVenta />
            </Block>
          )
        }
        aside={
          datos && (
            <>
              <Block title="3. Certificado de ARCA">
                <Certificado
                  // Cada ambiente tiene el suyo.
                  key={datos.environment}
                  environment={datos.environment}
                  certificate={certificate}
                  hasPendingRequest={hasPendingRequest}
                />
              </Block>
              <Block title="4. Probar y activar">
                <Activacion isEnabled={isEnabled} />
              </Block>
            </>
          )
        }
      />
    </div>
  );
}
