import { request as httpRequest } from 'node:http';
import { Agent, request as httpsRequest } from 'node:https';
import { XMLParser } from 'fast-xml-parser';
import { ArcaError } from './arca-error';

const TIMEOUT_MS = 20_000;
const NO_ANSWER = 'ARCA no responde.';

/**
 * El servidor de producción usa parámetros Diffie-Hellman cortos, que Node rechaza por
 * defecto. Se aceptan solo en estas conexiones; el certificado del servidor se verifica igual.
 */
const agent = new Agent({ ciphers: 'DEFAULT@SECLEVEL=1' });

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
});

export type XmlNode = { [tag: string]: XmlValue };
type XmlValue = string | XmlNode | XmlValue[] | undefined;

export function parseXml(xml: string): XmlNode {
  return parser.parse(xml) as XmlNode;
}

const isNode = (value: XmlValue): value is XmlNode =>
  typeof value === 'object' && !Array.isArray(value);

/** Baja por los nodos indicados; vacío si alguno no está. */
export function child(node: XmlNode, ...path: string[]): XmlNode {
  return path.reduce<XmlNode>((current, tag) => {
    const value = current[tag];
    return isNode(value) ? value : {};
  }, node);
}

/** Un nodo repetible: ARCA manda uno solo o varios con el mismo nombre. */
export function children(node: XmlNode, tag: string): XmlNode[] {
  return [node[tag]].flat().filter(isNode);
}

export function text(node: XmlNode, tag: string): string {
  const value = node[tag];
  return typeof value === 'string' ? value : '';
}

export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

type XmlInput = string | number | XmlFields | XmlFields[] | undefined;
export type XmlFields = { [tag: string]: XmlInput };

/** Arma XML en el orden en que se escriben los campos, que ARCA exige. Omite los vacíos. */
export function toXml(fields: XmlFields, prefix = ''): string {
  return Object.entries(fields)
    .flatMap(([tag, value]) =>
      [value].flat().map((item) => {
        if (item === undefined) return '';
        const content = typeof item === 'object' ? toXml(item, prefix) : escapeXml(String(item));
        return `<${prefix}${tag}>${content}</${prefix}${tag}>`;
      }),
    )
    .join('');
}

function post(url: string, soapAction: string, body: string): Promise<string> {
  const send = url.startsWith('https:') ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const request = send(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'text/xml; charset=utf-8',
          'Content-Length': Buffer.byteLength(body),
          SOAPAction: `"${soapAction}"`,
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(url.startsWith('https:') ? { agent } : {}),
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () =>
          response.complete
            ? resolve(Buffer.concat(chunks).toString('utf8'))
            : reject(new Error('Respuesta incompleta')),
        );
      },
    );
    request.on('error', reject);
    request.end(body);
  });
}

export interface SoapResponse {
  raw: string;
  body: XmlNode;
  fault: { code: string; text: string } | null;
}

export async function callSoap(
  url: string,
  soapAction: string,
  namespace: string,
  content: string,
): Promise<SoapResponse> {
  const envelope =
    '<?xml version="1.0" encoding="utf-8"?>' +
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${namespace}">` +
    `<soapenv:Header/><soapenv:Body>${content}</soapenv:Body></soapenv:Envelope>`;
  const startedAt = Date.now();
  const raw = await post(url, soapAction, envelope).catch((cause: unknown) => {
    const action = soapAction.split('/').at(-1);
    throw new ArcaError('UNAVAILABLE', NO_ANSWER, {
      cause,
      elapsedMs: Date.now() - startedAt,
      ...(action ? { action } : {}),
    });
  });
  let root: XmlNode;
  try {
    root = parseXml(raw);
  } catch (cause) {
    throw new ArcaError('UNAVAILABLE', NO_ANSWER, { cause });
  }
  const body = child(root, 'Envelope', 'Body');
  // Un corte de mantenimiento devuelve una página HTML.
  if (Object.keys(body).length === 0) throw new ArcaError('UNAVAILABLE', NO_ANSWER);
  const fault = child(body, 'Fault');
  return {
    raw,
    body,
    fault: text(fault, 'faultcode')
      ? { code: text(fault, 'faultcode'), text: text(fault, 'faultstring') }
      : null,
  };
}
