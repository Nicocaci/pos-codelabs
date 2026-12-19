import { randomInt } from 'node:crypto';
import forge from 'node-forge';
import { ArcaError } from './arca-error';
import { callSoap, child, parseXml, text, toXml } from './soap';

const NAMESPACE = 'http://wsaa.view.sua.dvadac.desein.afip.gov';
const SERVICE = 'wsfe';
const MINUTE = 60_000;

/** Permiso para usar la facturación electrónica: dura 12 horas. */
export interface AccessTicket {
  token: string;
  sign: string;
  expiresAt: Date;
}

/** Fecha con el huso de Argentina, que no tiene horario de verano. */
const toLocalIso = (time: number) =>
  `${new Date(time - 3 * 60 * MINUTE).toISOString().slice(0, 19)}-03:00`;

function createRequest(now: number): string {
  const header = {
    uniqueId: randomInt(1, 2 ** 32 - 1),
    // Margen por si el reloj del servidor no coincide con el de ARCA.
    generationTime: toLocalIso(now - 10 * MINUTE),
    expirationTime: toLocalIso(now + 10 * MINUTE),
  };
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<loginTicketRequest version="1.0">${toXml({ header, service: SERVICE })}</loginTicketRequest>`
  );
}

/** Mensaje CMS firmado, como pide la especificación del WSAA (SHA1 con RSA). */
function signRequest(content: string, certificatePem: string, privateKeyPem: string): string {
  const certificate = forge.pki.certificateFromPem(certificatePem);
  const message = forge.pkcs7.createSignedData();
  message.content = forge.util.createBuffer(content, 'utf8');
  message.addCertificate(certificate);
  message.addSigner({
    key: forge.pki.privateKeyFromPem(privateKeyPem),
    certificate,
    digestAlgorithm: forge.pki.oids['sha1'] as string,
    authenticatedAttributes: [
      { type: forge.pki.oids['contentType'] as string, value: forge.pki.oids['data'] as string },
      { type: forge.pki.oids['messageDigest'] as string },
      { type: forge.pki.oids['signingTime'] as string },
    ],
  });
  message.sign();
  return forge.util.encode64(forge.asn1.toDer(message.toAsn1()).getBytes());
}

const CONFIG_MESSAGES: Record<string, string> = {
  'coe.notAuthorized':
    'El certificado no tiene permiso para facturar. Autorizá el servicio "wsfe" en ARCA.',
  'cms.cert.expired': 'El certificado está vencido. Generá un pedido nuevo.',
  'cms.cert.untrusted':
    'ARCA no reconoce el certificado. Revisá que sea del ambiente elegido (prueba o producción).',
};

function toError(code: string, message: string): ArcaError {
  // El servicio de ARCA antepone un prefijo: "ns1:coe.notAuthorized".
  const name = code.split(':').at(-1) ?? code;
  if (name === 'coe.alreadyAuthenticated') {
    return new ArcaError('UNAVAILABLE', 'ARCA todavía tiene abierto un permiso anterior.', {
      code: name,
      retryAfterMs: 10 * MINUTE,
    });
  }
  // Solo estos errores se arreglan esperando: lo aclara la especificación.
  if (name.startsWith('wsaa.') || name === 'wsn.unavailable') {
    return new ArcaError('UNAVAILABLE', 'ARCA no está disponible en este momento.', { code: name });
  }
  return new ArcaError('CONFIG', CONFIG_MESSAGES[name] ?? `ARCA rechazó el acceso: ${message}`, {
    code: name,
  });
}

export async function requestTicket(
  url: string,
  certificatePem: string,
  privateKeyPem: string,
): Promise<AccessTicket> {
  const cms = signRequest(createRequest(Date.now()), certificatePem, privateKeyPem);
  const { body, fault } = await callSoap(
    url,
    '',
    NAMESPACE,
    `<ar:loginCms><ar:in0>${cms}</ar:in0></ar:loginCms>`,
  );
  if (fault) throw toError(fault.code, fault.text);
  const response = child(
    parseXml(text(child(body, 'loginCmsResponse'), 'loginCmsReturn')),
    'loginTicketResponse',
  );
  const ticket = {
    token: text(child(response, 'credentials'), 'token'),
    sign: text(child(response, 'credentials'), 'sign'),
    expiresAt: new Date(text(child(response, 'header'), 'expirationTime')),
  };
  if (!ticket.token || !ticket.sign || Number.isNaN(ticket.expiresAt.getTime())) {
    throw new ArcaError('UNAVAILABLE', 'ARCA dio una respuesta incompleta.');
  }
  return ticket;
}
