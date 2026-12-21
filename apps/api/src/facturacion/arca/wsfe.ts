import type { IvaLine } from '@codelabs-pos/shared';
import { ArcaError, type ArcaMessage } from './arca-error';
import { callSoap, child, children, text, toXml, type XmlFields, type XmlNode } from './soap';

const NAMESPACE = 'http://ar.gov.afip.dif.FEV1/';

const PRODUCTS = 1;
const FINAL_CONSUMER = 5;
/** Alícuota en centésimos de punto → código de ARCA. */
const IVA_IDS: Record<number, number> = { 0: 3, 1050: 4, 2100: 5, 2700: 6, 500: 8, 250: 9 };

const NOT_FOUND = '602';
const WRONG_NUMBER_OR_DATE = '10016';
const UNAVAILABLE_CODES = new Set(['500', '501', '502']);
const TICKET_CODES = new Set(['600', '601']);
/** El problema es del comercio o del punto de venta, no de un comprobante puntual. */
const CONFIG_CODES = new Set(['10000', '10005', '11002']);

export interface WsfeAuth {
  url: string;
  cuit: string;
  token: string;
  sign: string;
}
/** Numeración propia por punto de venta y tipo. */
export interface Serie {
  salesPoint: number;
  voucherType: number;
}
export interface CaeRequest extends Serie {
  number: number;
  /** "2026-12-19" */
  issueDate: string;
  docType: number;
  docNumber: string;
  totalCents: number;
  netCents: number;
  ivaCents: number;
  /** Vacío en los comprobantes C. */
  ivaLines: IvaLine[];
  associated?: Serie & { number: number; issueDate: string };
}
export interface Authorization {
  cae: string;
  caeExpiresAt: string;
  raw: string;
}
export type CaeResult =
  | ({ isAuthorized: true } & Authorization)
  | { isAuthorized: false; messages: ArcaMessage[]; isWrongNumberOrDate: boolean; raw: string };
export interface FoundVoucher extends Authorization {
  issueDate: string;
  docType: number;
  docNumber: string;
  totalCents: number;
}

const toArcaDate = (date: string) => date.replaceAll('-', '');
const fromArcaDate = (date: string) => date.replace(/^(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3');
const toAmount = (cents: number) =>
  `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

function readMessages(node: XmlNode, list: string, item: string): ArcaMessage[] {
  return children(child(node, list), item).map((message) => ({
    code: text(message, 'Code'),
    text: text(message, 'Msg'),
  }));
}

export const describe = (messages: readonly ArcaMessage[]) =>
  messages.map(({ code, text: message }) => `${message} (código ${code})`).join(' · ');

async function call(
  { url, cuit, token, sign }: WsfeAuth,
  method: string,
  fields: XmlFields,
): Promise<{ result: XmlNode; errors: ArcaMessage[]; raw: string }> {
  const { body, fault, raw } = await callSoap(
    url,
    NAMESPACE + method,
    NAMESPACE,
    toXml({ [method]: { Auth: { Token: token, Sign: sign, Cuit: cuit }, ...fields } }, 'ar:'),
  );
  if (fault) {
    throw new ArcaError('UNAVAILABLE', 'ARCA no pudo procesar el pedido.', { cause: fault });
  }
  const result = child(body, `${method}Response`, `${method}Result`);
  const errors = readMessages(result, 'Errors', 'Err');
  const find = (codes: Set<string>) => errors.find(({ code }) => codes.has(code));
  if (find(UNAVAILABLE_CODES)) {
    throw new ArcaError('UNAVAILABLE', 'ARCA tiene un problema interno.', { cause: errors });
  }
  const ticketError = find(TICKET_CODES);
  if (ticketError) {
    throw new ArcaError(
      'CONFIG',
      'El certificado no está autorizado a facturar por ese CUIT. Revisá los permisos en ARCA.',
      { code: ticketError.code },
    );
  }
  if (find(CONFIG_CODES)) {
    throw new ArcaError('CONFIG', `ARCA no acepta la configuración: ${describe(errors)}`, {
      ...(errors[0] ? { code: errors[0].code } : {}),
    });
  }
  return { result, errors, raw };
}

export const isTicketError = (error: unknown): boolean =>
  error instanceof ArcaError && TICKET_CODES.has(error.detail.code ?? '');

export async function getLastNumber(auth: WsfeAuth, serie: Serie): Promise<number> {
  const { result, errors } = await call(auth, 'FECompUltimoAutorizado', {
    PtoVta: serie.salesPoint,
    CbteTipo: serie.voucherType,
  });
  const number = text(result, 'CbteNro');
  if (errors.length > 0 || !/^\d+$/.test(number)) {
    throw new ArcaError('UNAVAILABLE', `ARCA no informó la numeración. ${describe(errors)}`.trim());
  }
  return Number(number);
}

/** Lo que ARCA tiene guardado con ese número, o null si no existe. */
export async function findVoucher(
  auth: WsfeAuth,
  { voucherType, salesPoint, number }: Serie & { number: number },
): Promise<FoundVoucher | null> {
  const { result, errors, raw } = await call(auth, 'FECompConsultar', {
    FeCompConsReq: { CbteTipo: voucherType, CbteNro: number, PtoVta: salesPoint },
  });
  if (errors.some(({ code }) => code === NOT_FOUND)) return null;
  const found = child(result, 'ResultGet');
  const cae = text(found, 'CodAutorizacion');
  if (!cae) {
    throw new ArcaError(
      'UNAVAILABLE',
      `ARCA no informó el comprobante. ${describe(errors)}`.trim(),
    );
  }
  return {
    cae,
    caeExpiresAt: fromArcaDate(text(found, 'FchVto')),
    issueDate: fromArcaDate(text(found, 'CbteFch')),
    docType: Number(text(found, 'DocTipo')),
    docNumber: text(found, 'DocNro'),
    totalCents: Math.round(Number(text(found, 'ImpTotal')) * 100),
    raw,
  };
}

export async function requestCae(auth: WsfeAuth, request: CaeRequest): Promise<CaeResult> {
  const { associated, ivaLines } = request;
  const { result, errors, raw } = await call(auth, 'FECAESolicitar', {
    FeCAEReq: {
      FeCabReq: { CantReg: 1, PtoVta: request.salesPoint, CbteTipo: request.voucherType },
      FeDetReq: {
        FECAEDetRequest: {
          Concepto: PRODUCTS,
          DocTipo: request.docType,
          DocNro: request.docNumber,
          CbteDesde: request.number,
          CbteHasta: request.number,
          CbteFch: toArcaDate(request.issueDate),
          ImpTotal: toAmount(request.totalCents),
          ImpTotConc: 0,
          ImpNeto: toAmount(request.netCents),
          ImpOpEx: 0,
          ImpTrib: 0,
          ImpIVA: toAmount(request.ivaCents),
          MonId: 'PES',
          MonCotiz: 1,
          CondicionIVAReceptorId: FINAL_CONSUMER,
          CbtesAsoc: associated && {
            CbteAsoc: {
              Tipo: associated.voucherType,
              PtoVta: associated.salesPoint,
              Nro: associated.number,
              Cuit: auth.cuit,
              CbteFch: toArcaDate(associated.issueDate),
            },
          },
          Iva:
            ivaLines.length === 0
              ? undefined
              : {
                  AlicIva: ivaLines.map(({ rate, netCents, ivaCents }) => ({
                    Id: IVA_IDS[rate],
                    BaseImp: toAmount(netCents),
                    Importe: toAmount(ivaCents),
                  })),
                },
        },
      },
    },
  });
  // El servidor responde FECAEDetResponse, como los ejemplos del manual; la definición del
  // manual dice FEDetResponse. Se aceptan las dos.
  const details = child(result, 'FeDetResp');
  const detail =
    children(details, 'FECAEDetResponse')[0] ?? children(details, 'FEDetResponse')[0] ?? {};
  const cae = text(detail, 'CAE');
  if (text(detail, 'Resultado') === 'A' && cae) {
    return {
      isAuthorized: true,
      cae,
      caeExpiresAt: fromArcaDate(text(detail, 'CAEFchVto')),
      raw,
    };
  }
  const messages = [...errors, ...readMessages(detail, 'Obs', 'Observaciones')];
  if (messages.length === 0) {
    throw new ArcaError('UNAVAILABLE', 'ARCA dio una respuesta incompleta.');
  }
  const config = messages.filter(({ code }) => CONFIG_CODES.has(code));
  if (config[0]) {
    throw new ArcaError('CONFIG', `ARCA no acepta la configuración: ${describe(config)}`, {
      code: config[0].code,
    });
  }
  return {
    isAuthorized: false,
    messages,
    isWrongNumberOrDate: messages.every(({ code }) => code === WRONG_NUMBER_OR_DATE),
    raw,
  };
}
