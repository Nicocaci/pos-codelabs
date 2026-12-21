import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dayOf } from '@codelabs-pos/shared';
import forge from 'node-forge';
import type { ArcaEndpoints } from '../src/facturacion/arca/endpoints';
import { child, children, parseXml, text, type XmlNode } from '../src/facturacion/arca/soap';

const IVA_RATES: Record<string, number> = { 3: 0, 4: 0.105, 5: 0.21, 6: 0.27, 8: 0.05, 9: 0.025 };
const CREDIT_NOTES: Record<string, string> = { 8: '6', 13: '11' };
const WSFE = 'http://ar.gov.afip.dif.FEV1/';

type Method = 'loginCms' | 'FECAESolicitar' | 'FECompUltimoAutorizado' | 'FECompConsultar';
type Fault =
  /** No llega a procesar el pedido. */
  | 'NO_ANSWER'
  /** Lo procesa, pero la respuesta se pierde. */
  | 'LOST_ANSWER'
  | 'HTML'
  | { fault: string }
  | { error: number };

export interface FakeVoucher {
  type: string;
  salesPoint: string;
  number: number;
  date: string;
  docType: string;
  docNumber: string;
  total: number;
  cae: string;
  detail: XmlNode;
}

/**
 * ARCA simulado: WSAA y WSFEv1 con las validaciones del manual que nos tocan.
 * `fail` provoca fallas y `hold` detiene un pedido a mitad de camino.
 */
export class FakeArca {
  vouchers: FakeVoucher[] = [];
  calls: Method[] = [];
  /** Puntos de venta dados de alta. Vacío: cualquiera. */
  salesPoints: string[] = [];
  /** Como responde el servidor real; el manual define FEDetResponse. */
  detailTag: 'FECAEDetResponse' | 'FEDetResponse' = 'FECAEDetResponse';
  private tickets = new Map<string, number>();
  private faults: { method: Method; fault: Fault }[] = [];
  private holds: { method: Method; arrived: () => void; released: Promise<void> }[] = [];
  private readonly server: Server;

  constructor() {
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        void this.handle(Buffer.concat(chunks).toString('utf8')).then((answer) => {
          if (answer === null) request.socket.destroy();
          else response.end(answer);
        });
      });
    });
  }

  async start(): Promise<ArcaEndpoints> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    const { port } = this.server.address() as AddressInfo;
    const urls = { wsaa: `http://127.0.0.1:${port}/wsaa`, wsfe: `http://127.0.0.1:${port}/wsfe` };
    return { HOMOLOGACION: urls, PRODUCCION: urls };
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  reset(): void {
    this.vouchers = [];
    this.calls = [];
    this.salesPoints = [];
    this.detailTag = 'FECAEDetResponse';
    this.tickets.clear();
    this.faults = [];
    this.holds = [];
  }

  fail(method: Method, fault: Fault, times = 1): void {
    for (let i = 0; i < times; i += 1) this.faults.push({ method, fault });
  }

  /** Detiene el próximo pedido: `arrived` avisa que llegó y `release` lo deja seguir. */
  hold(method: Method): { arrived: Promise<void>; release: () => void } {
    let release = () => {};
    let arrive = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    this.holds.push({ method, arrived: arrive, released });
    return { arrived, release };
  }

  count(method: Method): number {
    return this.calls.filter((item) => item === method).length;
  }

  private async handle(xml: string): Promise<string | null> {
    const body = child(parseXml(xml), 'Envelope', 'Body');
    const method = Object.keys(body)[0] as Method;
    const request = child(body, method);
    this.calls.push(method);

    const holdIndex = this.holds.findIndex((item) => item.method === method);
    const [hold] = holdIndex < 0 ? [] : this.holds.splice(holdIndex, 1);
    if (hold) {
      hold.arrived();
      await hold.released;
    }
    const faultIndex = this.faults.findIndex((item) => item.method === method);
    const fault = faultIndex < 0 ? undefined : this.faults.splice(faultIndex, 1)[0]?.fault;
    if (fault === 'NO_ANSWER') return null;
    if (fault === 'HTML') return '<html><body>En mantenimiento</body></html>';
    if (typeof fault === 'object' && 'fault' in fault) return soapFault(fault.fault);
    if (typeof fault === 'object') return result(method, err(fault.error, 'Error provocado'));

    const answer =
      method === 'loginCms'
        ? this.login(text(request, 'in0'))
        : result(method, this.wsfe(method, request));
    return fault === 'LOST_ANSWER' ? null : answer;
  }

  private login(cms: string): string {
    const der = forge.util.decode64(cms);
    const message = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(der));
    const subject = (message as forge.pkcs7.PkcsSignedData).certificates[0]?.subject.hash as string;
    const content = /<loginTicketRequest[\s\S]*<\/loginTicketRequest>/.exec(der)?.[0] ?? '';
    const header = child(parseXml(content), 'loginTicketRequest', 'header');
    const isCurrent =
      Date.parse(text(header, 'generationTime')) <= Date.now() &&
      Date.parse(text(header, 'expirationTime')) > Date.now();
    if (!isCurrent) return soapFault('ns1:xml.expirationTime.expired');
    if ((this.tickets.get(subject) ?? 0) > Date.now()) {
      return soapFault('ns1:coe.alreadyAuthenticated');
    }
    const expiresAt = Date.now() + 12 * 3_600_000;
    this.tickets.set(subject, expiresAt);
    const response =
      '<?xml version="1.0" encoding="UTF-8"?><loginTicketResponse version="1.0"><header>' +
      `<expirationTime>${new Date(expiresAt).toISOString()}</expirationTime></header>` +
      '<credentials><token>TOKEN</token><sign>SIGN</sign></credentials></loginTicketResponse>';
    const escaped = response.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return envelope(
      `<loginCmsResponse><loginCmsReturn>${escaped}</loginCmsReturn></loginCmsResponse>`,
    );
  }

  private wsfe(method: Method, request: XmlNode): string {
    const auth = child(request, 'Auth');
    if (text(auth, 'Token') !== 'TOKEN' || text(auth, 'Sign') !== 'SIGN') {
      return err(600, 'No se corresponden token y firma');
    }
    if (method === 'FECompUltimoAutorizado') {
      const salesPoint = text(request, 'PtoVta');
      if (!this.hasSalesPoint(salesPoint)) return err(11002, 'Punto de venta no habilitado');
      const last = this.last(text(request, 'CbteTipo'), salesPoint);
      return `<CbteNro>${last?.number ?? 0}</CbteNro>`;
    }
    if (method === 'FECompConsultar') return this.find(child(request, 'FeCompConsReq'));
    return this.authorize(child(request, 'FeCAEReq'), text(auth, 'Cuit'));
  }

  private find(request: XmlNode): string {
    const voucher = this.vouchers.find(
      (item) =>
        item.type === text(request, 'CbteTipo') &&
        item.salesPoint === text(request, 'PtoVta') &&
        item.number === Number(text(request, 'CbteNro')),
    );
    if (!voucher) return err(602, 'No existen datos en nuestros registros');
    return (
      `<ResultGet><DocTipo>${voucher.docType}</DocTipo><DocNro>${voucher.docNumber}</DocNro>` +
      `<CbteFch>${voucher.date}</CbteFch><ImpTotal>${voucher.total}</ImpTotal>` +
      `<Resultado>A</Resultado><CodAutorizacion>${voucher.cae}</CodAutorizacion>` +
      `<EmisionTipo>CAE</EmisionTipo><FchVto>20991231</FchVto></ResultGet>`
    );
  }

  private authorize(request: XmlNode, cuit: string): string {
    const head = child(request, 'FeCabReq');
    const type = text(head, 'CbteTipo');
    const salesPoint = text(head, 'PtoVta');
    const detail = child(request, 'FeDetReq', 'FECAEDetRequest');
    if (!this.hasSalesPoint(salesPoint)) return err(10005, 'El punto de venta no es del tipo RECE');
    const problem = this.validate(type, salesPoint, detail, cuit);
    if (problem) {
      const [code, message] = problem;
      return (
        `<FeCabResp><Resultado>R</Resultado></FeCabResp><FeDetResp><${this.detailTag}>` +
        `<Resultado>R</Resultado><CAE></CAE><CAEFchVto></CAEFchVto><Obs><Observaciones><Code>${code}</Code>` +
        `<Msg>${message}</Msg></Observaciones></Obs></${this.detailTag}></FeDetResp>`
      );
    }
    const voucher: FakeVoucher = {
      type,
      salesPoint,
      number: Number(text(detail, 'CbteDesde')),
      date: text(detail, 'CbteFch'),
      docType: text(detail, 'DocTipo'),
      docNumber: text(detail, 'DocNro'),
      total: Number(text(detail, 'ImpTotal')),
      cae: String(70_000_000_000_000 + this.vouchers.length + 1),
      detail,
    };
    this.vouchers.push(voucher);
    return (
      `<FeCabResp><Resultado>A</Resultado></FeCabResp><FeDetResp><${this.detailTag}>` +
      `<Resultado>A</Resultado><CAE>${voucher.cae}</CAE><CAEFchVto>20991231</CAEFchVto>` +
      `</${this.detailTag}></FeDetResp>`
    );
  }

  private validate(
    type: string,
    salesPoint: string,
    detail: XmlNode,
    cuit: string,
  ): [number, string] | null {
    const amount = (tag: string) => Number(text(detail, tag));
    const isClose = (a: number, b: number) => Math.abs(a - b) <= 0.0100001;
    const last = this.last(type, salesPoint);
    const date = text(detail, 'CbteFch');
    const today = dayOf(new Date()).replaceAll('-', '');
    const oldest = dayOf(new Date(Date.now() - 5 * 86_400_000)).replaceAll('-', '');
    const number = Number(text(detail, 'CbteDesde'));
    if (
      number !== (last?.number ?? 0) + 1 ||
      date < oldest ||
      date > today ||
      date < (last?.date ?? '')
    ) {
      return [10016, 'El numero o fecha del comprobante no se corresponde'];
    }
    const isFinal = text(detail, 'DocTipo') === '99';
    if (isFinal !== (text(detail, 'DocNro') === '0')) return [10015, 'Documento invalido'];
    if (isFinal && amount('ImpTotal') >= 10_000_000) return [10015, 'Falta el documento'];
    if (text(detail, 'DocNro') === '99999999') return [10015, 'Documento inexistente'];
    if (text(detail, 'CondicionIVAReceptorId') !== '5') return [10246, 'Falta la condicion'];
    const lines = children(child(detail, 'Iva'), 'AlicIva');
    if (type === '11' || type === '13') {
      if (lines.length > 0 || amount('ImpIVA') !== 0) return [10071, 'C no informa IVA'];
    } else {
      const sum = (tag: string) =>
        lines.reduce((total, line) => total + Number(text(line, tag)), 0);
      if (!isClose(sum('BaseImp'), amount('ImpNeto'))) return [10061, 'No coincide el neto'];
      if (!isClose(sum('Importe'), amount('ImpIVA'))) return [10023, 'No coincide el IVA'];
      for (const line of lines) {
        const rate = IVA_RATES[text(line, 'Id')];
        if (rate === undefined) return [10019, 'Alicuota invalida'];
        if (Number(text(line, 'BaseImp')) <= 0) return [10020, 'BaseImp debe ser mayor a 0'];
        if (!isClose(Number(text(line, 'BaseImp')) * rate, Number(text(line, 'Importe')))) {
          return [10051, 'El IVA no corresponde a la alicuota'];
        }
      }
    }
    if (!isClose(amount('ImpNeto') + amount('ImpIVA'), amount('ImpTotal'))) {
      return [10048, 'No coincide el total'];
    }
    const invoiceType = CREDIT_NOTES[type];
    if (invoiceType) {
      const associated = child(detail, 'CbtesAsoc', 'CbteAsoc');
      const invoice = this.vouchers.find(
        (item) =>
          item.type === invoiceType &&
          item.type === text(associated, 'Tipo') &&
          item.salesPoint === text(associated, 'PtoVta') &&
          item.number === Number(text(associated, 'Nro')) &&
          item.date === text(associated, 'CbteFch'),
      );
      if (!invoice || text(associated, 'Cuit') !== cuit) return [10197, 'Falta el asociado'];
    }
    return null;
  }

  private hasSalesPoint(salesPoint: string): boolean {
    return this.salesPoints.length === 0 || this.salesPoints.includes(salesPoint);
  }

  private last(type: string, salesPoint: string): FakeVoucher | undefined {
    return this.vouchers
      .filter((item) => item.type === type && item.salesPoint === salesPoint)
      .at(-1);
  }
}

const err = (code: number, message: string) =>
  `<Errors><Err><Code>${code}</Code><Msg>${message}</Msg></Err></Errors>`;
const envelope = (body: string) =>
  '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
  `<soap:Body>${body}</soap:Body></soap:Envelope>`;
const result = (method: string, content: string) =>
  envelope(
    `<${method}Response xmlns="${WSFE}"><${method}Result>${content}</${method}Result></${method}Response>`,
  );
const soapFault = (code: string) =>
  envelope(
    `<soap:Fault><faultcode>${code}</faultcode><faultstring>Falla</faultstring></soap:Fault>`,
  );
