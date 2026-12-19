import { createPrivateKey as readPrivateKey, generateKeyPair, X509Certificate } from 'node:crypto';
import { promisify } from 'node:util';
import { BadRequestException } from '@nestjs/common';
import forge from 'node-forge';

const SERIAL_NUMBER_OID = '2.5.4.5';
const SYSTEM_NAME = 'codelabs-pos';

export async function createPrivateKey(): Promise<string> {
  const { privateKey } = await promisify(generateKeyPair)('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return privateKey;
}

/** Pedido de certificado con el formato que exige ARCA: C, O, CN y serialNumber "CUIT …". */
export function createCsr(privateKeyPem: string, cuit: string, legalName: string): string {
  const privateKey = forge.pki.privateKeyFromPem(privateKeyPem);
  const csr = forge.pki.createCertificationRequest();
  csr.publicKey = forge.pki.setRsaPublicKey(privateKey.n, privateKey.e);
  // El certificado admite pocos caracteres: se quitan acentos y símbolos.
  const organization = legalName
    .normalize('NFD')
    .replace(/[^A-Za-z0-9 .,-]/g, '')
    .trim()
    .slice(0, 64);
  csr.setSubject([
    { shortName: 'C', value: 'AR' },
    { shortName: 'O', value: organization || cuit },
    { shortName: 'CN', value: SYSTEM_NAME },
    { type: SERIAL_NUMBER_OID, value: `CUIT ${cuit}` },
  ]);
  csr.sign(privateKey, forge.md.sha256.create());
  return forge.pki.certificationRequestToPem(csr);
}

export interface ParsedCertificate {
  pem: string;
  expiresAt: Date;
  matches: (privateKeyPem: string) => boolean;
}

export function parseCertificate(text: string): ParsedCertificate {
  let certificate: X509Certificate;
  try {
    certificate = new X509Certificate(text);
  } catch {
    throw new BadRequestException(
      'Eso no es un certificado. Copialo completo, desde "BEGIN CERTIFICATE" hasta "END CERTIFICATE".',
    );
  }
  return {
    pem: certificate.toString(),
    expiresAt: new Date(certificate.validTo),
    matches: (privateKeyPem) => certificate.checkPrivateKey(readPrivateKey(privateKeyPem)),
  };
}
