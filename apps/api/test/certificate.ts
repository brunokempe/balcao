import forge from 'node-forge';

export const TEST_CNPJ = '12345678000195';

/** Certificado A1 de mentira, gerado na hora, com o CNPJ no nome como no e-CNPJ. */
export function testPfx(password: string, notAfter = new Date(Date.now() + 86_400_000)) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = notAfter;
  const subject = [{ name: 'commonName', value: `LOJA TESTE LTDA:${TEST_CNPJ}` }];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: '3des' });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
}
