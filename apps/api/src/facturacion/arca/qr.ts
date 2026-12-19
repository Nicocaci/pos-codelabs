import { VOUCHER_TYPES, type Autorizacion, type ClaseComprobante } from '@codelabs-pos/shared';

/** Dirección que codifica el QR del comprobante (formato versión 1 de ARCA). */
export function createQrUrl(
  voucher: Omit<Autorizacion, 'qrUrl' | 'ivaCents' | 'caeExpiresAt'> & {
    kind: ClaseComprobante;
    totalCents: number;
    docType: number;
    docNumber: string;
  },
): string {
  const data = {
    ver: 1,
    fecha: voucher.issueDate,
    cuit: Number(voucher.issuer.cuit),
    ptoVta: voucher.salesPoint,
    tipoCmp: VOUCHER_TYPES[voucher.kind][voucher.letter],
    nroCmp: voucher.number,
    importe: voucher.totalCents / 100,
    moneda: 'PES',
    ctz: 1,
    tipoDocRec: voucher.docType,
    nroDocRec: Number(voucher.docNumber),
    tipoCodAut: 'E',
    codAut: Number(voucher.cae),
  };
  const encoded = Buffer.from(JSON.stringify(data)).toString('base64');
  return `https://www.arca.gob.ar/fe/qr/?p=${encodeURIComponent(encoded)}`;
}
