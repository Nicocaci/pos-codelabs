import forge from 'node-forge';

const ca = forge.pki.rsa.generateKeyPair(1024);

/** Firma un pedido de certificado como lo haría ARCA. */
export function signCsr(csrPem: string, { daysValid = 365 } = {}): string {
  const csr = forge.pki.certificationRequestFromPem(csrPem);
  if (!csr.verify() || !csr.publicKey) throw new Error('El pedido no está bien firmado');
  const certificate = forge.pki.createCertificate();
  certificate.publicKey = csr.publicKey;
  certificate.serialNumber = '01';
  certificate.validity.notBefore = new Date(Date.now() - 10 * 86_400_000);
  certificate.validity.notAfter = new Date(Date.now() + daysValid * 86_400_000);
  certificate.setSubject(csr.subject.attributes);
  certificate.setIssuer([{ shortName: 'CN', value: 'ARCA de prueba' }]);
  certificate.sign(ca.privateKey, forge.md.sha256.create());
  return forge.pki.certificateToPem(certificate);
}

export function readCsrSubject(csrPem: string): Record<string, string> {
  const csr = forge.pki.certificationRequestFromPem(csrPem);
  return Object.fromEntries(
    csr.subject.attributes.map((item) => [item.shortName ?? item.type, String(item.value)]),
  );
}
