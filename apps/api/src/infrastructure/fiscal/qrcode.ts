import { createHash } from 'node:crypto';
import type { Environment } from '../../domain/fiscal/nfce.ts';

/*
 * QR Code da NFC-e, versão 2 (NT 2016.002), que usa o CSC da loja. A versão 3 (NT 2025.001)
 * dispensa o CSC, mas é opcional e o fim da v2 ainda não tem data.
 */

/** Endereços da Sefaz-SP: confira no portal antes de ir para produção. */
export const SP_NFCE_URLS: Record<Environment, { qrCode: string; lookup: string }> = {
  1: {
    qrCode: 'https://www.nfce.fazenda.sp.gov.br/qrcode',
    lookup: 'https://www.nfce.fazenda.sp.gov.br/consulta',
  },
  2: {
    qrCode: 'https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode',
    lookup: 'https://www.homologacao.nfce.fazenda.sp.gov.br/consulta',
  },
};

export interface Csc {
  /** Identificador do CSC na Sefaz, sem zeros à esquerda. */
  id: string;
  token: string;
}

const sha1Hex = (text: string) => createHash('sha1').update(text).digest('hex').toUpperCase();
const QR_VERSION = '2';

/** Emissão normal: chave | versão | ambiente | id do CSC | hash. */
export function onlineQrCode(accessKey: string, environment: Environment, csc: Csc): string {
  const id = String(Number(csc.id));
  const params = [accessKey, QR_VERSION, String(environment), id].join('|');
  return `${SP_NFCE_URLS[environment].qrCode}?p=${params}|${sha1Hex(params + csc.token)}`;
}

/**
 * Contingência off-line: inclui o dia da emissão, o valor e o DigestValue da assinatura em
 * hexadecimal, porque a nota ainda não passou pela Sefaz. Validar na homologação antes do uso.
 */
export function offlineQrCode(
  accessKey: string,
  environment: Environment,
  csc: Csc,
  details: { day: string; totalCents: number; digestValue: string },
): string {
  const id = String(Number(csc.id));
  const digestHex = Buffer.from(details.digestValue, 'utf8').toString('hex');
  const params = [
    accessKey,
    QR_VERSION,
    String(environment),
    details.day,
    (details.totalCents / 100).toFixed(2),
    digestHex,
    id,
  ].join('|');
  return `${SP_NFCE_URLS[environment].qrCode}?p=${params}|${sha1Hex(params + csc.token)}`;
}
