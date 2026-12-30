import forge from 'node-forge';
import { DomainError } from '../../domain/errors.ts';

/** Certificado A1 da loja já aberto: chave privada e certificado em PEM, prontos para assinar. */
export interface Certificate {
  privateKeyPem: string;
  certificatePem: string;
  /** Certificado em DER base64, como vai no X509Certificate da assinatura. */
  certificateBase64: string;
  /** CNPJ gravado no certificado (e-CNPJ), quando houver. */
  cnpj: string | null;
  validUntil: Date;
  /** O arquivo .pfx original, para a conexão TLS com a Sefaz. */
  pfx: Buffer;
  password: string;
}

const invalid = (message: string) => new DomainError('invalid', 'invalid_certificate', message);

export function openCertificate(pfx: Buffer, password: string, now = new Date()): Certificate {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString('binary')));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, password);
  } catch {
    throw invalid('Não foi possível abrir o certificado. Confira o arquivo .pfx e a senha.');
  }
  const keyOid = forge.pki.oids.pkcs8ShroudedKeyBag ?? '';
  const certOid = forge.pki.oids.certBag ?? '';
  const privateKey = p12.getBags({ bagType: keyOid })[keyOid]?.[0]?.key as
    forge.pki.rsa.PrivateKey | undefined;
  const certificates = (p12.getBags({ bagType: certOid })[certOid] ?? []).flatMap(({ cert }) =>
    cert ? [cert] : [],
  );
  if (!privateKey) throw invalid('O arquivo não tem a chave privada do certificado.');
  // Na cadeia vêm também as autoridades certificadoras; o da loja é o que combina com a chave.
  const publicPem = forge.pki.publicKeyToPem(forge.pki.setRsaPublicKey(privateKey.n, privateKey.e));
  const certificate = certificates.find(
    (cert) => forge.pki.publicKeyToPem(cert.publicKey) === publicPem,
  );
  if (!certificate) throw invalid('O certificado da loja não está no arquivo.');
  if (certificate.validity.notAfter < now) {
    throw invalid('O certificado venceu. Renove o A1 com a certificadora.');
  }

  // No e-CNPJ da ICP-Brasil o nome comum termina com o CNPJ: "RAZAO SOCIAL LTDA:12345678000199".
  const commonName = String(certificate.subject.getField('CN')?.value ?? '');
  const cnpj = commonName.match(/(\d{14})$/)?.[1] ?? null;

  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(certificate)).getBytes();
  return {
    privateKeyPem: forge.pki.privateKeyToPem(privateKey),
    certificatePem: forge.pki.certificateToPem(certificate),
    certificateBase64: forge.util.encode64(der),
    cnpj,
    validUntil: certificate.validity.notAfter,
    pfx,
    password,
  };
}
