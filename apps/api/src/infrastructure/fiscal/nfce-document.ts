import { randomInt } from 'node:crypto';
import { buildNfce, NFE_NAMESPACE, type NfceDraft } from '../../domain/fiscal/nfce.ts';
import { el, serialize } from '../../domain/fiscal/xml.ts';
import type { Certificate } from './certificate.ts';
import { offlineQrCode, onlineQrCode, SP_NFCE_URLS, type Csc } from './qrcode.ts';
import { signElement } from './signer.ts';

export interface SignedNfce {
  accessKey: string;
  totalCents: number;
  /** Documento NFe completo e assinado, pronto para o lote de envio. */
  xml: string;
  qrCodeUrl: string;
  lookupUrl: string;
}

const CODE_LIMIT = 100_000_000;

/** Monta, assina e completa a NFC-e com o QR Code: o passo antes de enviar para a Sefaz. */
export function signNfce(draft: NfceDraft, certificate: Certificate, csc: Csc): SignedNfce {
  const { accessKey, totalCents, infNFe } = buildNfce(draft, () => randomInt(CODE_LIMIT));
  const { signature, digestValue } = signElement(infNFe, certificate);
  const qrCodeUrl = draft.contingency
    ? offlineQrCode(accessKey, draft.environment, csc, {
        day: dayOf(draft.issuedAt),
        totalCents,
        digestValue,
      })
    : onlineQrCode(accessKey, draft.environment, csc);
  const lookupUrl = SP_NFCE_URLS[draft.environment].lookup;
  const document = el(
    'NFe',
    [infNFe, el('infNFeSupl', [el('qrCode', qrCodeUrl), el('urlChave', lookupUrl)]), signature],
    [['xmlns', NFE_NAMESPACE]],
  );
  return { accessKey, totalCents, xml: serialize(document), qrCodeUrl, lookupUrl };
}

/** Dia do mês da emissão no fuso de Brasília, com dois dígitos. */
const dayOf = (date: Date) => new Date(date.getTime() - 3 * 3_600_000).toISOString().slice(8, 10);
