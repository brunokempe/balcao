import { createHash, createSign } from 'node:crypto';
import { NFE_NAMESPACE } from '../../domain/fiscal/nfce.ts';
import { el, serialize, type XmlElement } from '../../domain/fiscal/xml.ts';
import type { Certificate } from './certificate.ts';

/*
 * Assinatura XMLDSig envelopada da NF-e: RSA-SHA1, canonicalização C14N 1.0 e referência ao Id
 * do infNFe, como no Manual de Orientação do Contribuinte. O escritor de XML já gera a forma
 * canônica, então o que é assinado é byte a byte o que vai no documento.
 */

const DSIG_NAMESPACE = 'http://www.w3.org/2000/09/xmldsig#';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';

const withNamespace = (element: XmlElement, namespace: string): XmlElement => ({
  ...element,
  // Na forma canônica, a declaração de namespace herdada aparece antes dos atributos.
  attributes: [['xmlns', namespace], ...element.attributes],
});

export interface SignedElement {
  signature: XmlElement;
  /** DigestValue em base64: entra no QR Code da contingência da NFC-e. */
  digestValue: string;
}

/** Assina um grupo com atributo Id (infNFe, infEvento) que fica dentro de um elemento da NF-e. */
export function signElement(element: XmlElement, certificate: Certificate): SignedElement {
  const id = element.attributes.find(([name]) => name === 'Id')?.[1];
  if (!id) throw new Error(`${element.name} sem Id`);
  const digestValue = createHash('sha1')
    .update(serialize(withNamespace(element, NFE_NAMESPACE)))
    .digest('base64');

  const signedInfo = el('SignedInfo', [
    el('CanonicalizationMethod', [], [['Algorithm', C14N]]),
    el('SignatureMethod', [], [['Algorithm', `${DSIG_NAMESPACE}rsa-sha1`]]),
    el(
      'Reference',
      [
        el('Transforms', [
          el('Transform', [], [['Algorithm', `${DSIG_NAMESPACE}enveloped-signature`]]),
          el('Transform', [], [['Algorithm', C14N]]),
        ]),
        el('DigestMethod', [], [['Algorithm', `${DSIG_NAMESPACE}sha1`]]),
        el('DigestValue', digestValue),
      ],
      [['URI', `#${id}`]],
    ),
  ]);
  const signatureValue = createSign('RSA-SHA1')
    .update(serialize(withNamespace(signedInfo, DSIG_NAMESPACE)))
    .sign(certificate.privateKeyPem, 'base64');

  const signature = el(
    'Signature',
    [
      signedInfo,
      el('SignatureValue', signatureValue),
      el('KeyInfo', el('X509Data', el('X509Certificate', certificate.certificateBase64))),
    ],
    [['xmlns', DSIG_NAMESPACE]],
  );
  return { signature, digestValue };
}
