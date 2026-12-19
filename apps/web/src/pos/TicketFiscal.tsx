import {
  CLASE_COMPROBANTE_NAMES,
  CONDICION_IVA_NAMES,
  formatCuit,
  formatVoucherNumber,
  VOUCHER_TYPES,
  type Autorizacion,
  type Comprobante,
  type Venta,
} from '@codelabs-pos/shared';
import { create } from 'qrcode';
import { formatDay } from '../lib/forms';
import { TicketRow } from './TicketRow';

const voucherName = (kind: Comprobante['kind'], { letter }: Autorizacion) =>
  `${CLASE_COMPROBANTE_NAMES[kind]} ${letter}`;

function Qr({ url }: { url: string }) {
  const { modules } = create(url, { errorCorrectionLevel: 'M' });
  const { size } = modules;
  const path = Array.from({ length: size * size }, (_, index) =>
    modules.data[index] ? `M${index % size} ${Math.floor(index / size)}h1v1h-1z` : '',
  ).join('');
  return (
    <svg
      role="img"
      aria-label="Código QR de ARCA"
      viewBox={`-4 -4 ${size + 8} ${size + 8}`}
      shapeRendering="crispEdges"
      // Lleva muchos datos: más chico no se lee bien impreso.
      style={{ width: '40mm', height: '40mm', margin: '0 auto' }}
    >
      <path d={path} fill="black" />
    </svg>
  );
}

export function FiscalHeader({
  venta,
  comprobante,
  authorization,
}: {
  venta: Venta;
  comprobante: Comprobante;
  authorization: Autorizacion;
}) {
  const { issuer, letter, salesPoint, number, issueDate } = authorization;
  const { kind, customer, isTest } = comprobante;
  const factura = venta.factura?.authorization;
  return (
    <>
      <header className="text-center">
        <p className="text-[1.3em] font-bold">{venta.comercioName}</p>
        <p>{issuer.legalName}</p>
        <p>{issuer.address}</p>
        <p>CUIT {formatCuit(issuer.cuit)}</p>
        <p>Ingresos brutos: {issuer.grossIncome}</p>
        <p>Inicio de actividades: {formatDay(issuer.activityStart)}</p>
        <p>{CONDICION_IVA_NAMES[issuer.ivaCondition]}</p>
      </header>
      <div className="mt-2 border-t border-dashed border-black pt-2">
        <p className="text-center text-[1.3em] font-bold uppercase">
          {voucherName(kind, authorization)}
        </p>
        <p className="text-center">Código {String(VOUCHER_TYPES[kind][letter]).padStart(3, '0')}</p>
        {isTest && (
          <p className="my-1 border border-black text-center font-bold">
            PRUEBA · SIN VALOR FISCAL
          </p>
        )}
        <p>N.º {formatVoucherNumber(salesPoint, number)}</p>
        <p>Fecha: {formatDay(issueDate)}</p>
        {kind === 'NOTA_CREDITO' && factura && (
          <p>
            Anula: {voucherName('FACTURA', factura)}{' '}
            {formatVoucherNumber(factura.salesPoint, factura.number)}
          </p>
        )}
        <p>A CONSUMIDOR FINAL</p>
        {customer && (
          <p>
            {customer.type}: {customer.number}
          </p>
        )}
      </div>
    </>
  );
}

export function FiscalFooter({ authorization }: { authorization: Autorizacion }) {
  const { letter, ivaCents, cae, caeExpiresAt, qrUrl } = authorization;
  return (
    <>
      {letter === 'B' && (
        <div className="mt-2 border-t border-dashed border-black pt-2">
          <p className="font-bold">Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)</p>
          <TicketRow label="IVA Contenido" cents={ivaCents} />
          <TicketRow label="Otros Impuestos Nacionales Indirectos" cents={0} />
        </div>
      )}
      <div className="mt-2 text-center">
        <Qr url={qrUrl} />
        <p>CAE N.º {cae}</p>
        <p>Vencimiento del CAE: {formatDay(caeExpiresAt)}</p>
      </div>
    </>
  );
}
