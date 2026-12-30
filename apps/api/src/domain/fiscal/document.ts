import type { Environment, FiscalEmitter } from './nfce.ts';

/**
 * - `authorized`: a Sefaz autorizou; vale como cupom fiscal.
 * - `contingency`: emitida sem a Sefaz (fora do ar); precisa ser transmitida em até 24 horas.
 * - `rejected`: a Sefaz recusou; corrija o motivo e emita de novo com o mesmo número.
 * - `canceled`: cancelada na Sefaz.
 */
export type NfceStatus = 'authorized' | 'contingency' | 'rejected' | 'canceled';

export interface NfceDocument {
  id: string;
  storeId: string;
  saleId: string;
  environment: Environment;
  series: number;
  number: number;
  accessKey: string;
  emissionType: 1 | 9;
  status: NfceStatus;
  totalCents: number;
  xml: string;
  protocolXml: string | null;
  protocolNumber: string | null;
  statusCode: string | null;
  statusMessage: string | null;
  qrCodeUrl: string;
  lookupUrl: string;
  issuedAt: string;
  authorizedAt: string | null;
  canceledAt: string | null;
  cancelXml: string | null;
  attempts: number;
}

/** Segredos da loja, só abertos na hora de assinar ou falar com a Sefaz. */
export interface FiscalSecrets {
  cscToken: string;
  /** Arquivo .pfx do certificado A1, em base64. */
  certificateBase64: string;
  certificatePassword: string;
}

export interface FiscalSettings {
  storeId: string;
  enabled: boolean;
  environment: Environment;
  series: number;
  emitter: FiscalEmitter;
  cscId: string;
  certificate: { cnpj: string | null; validUntil: string } | null;
  updatedAt: string;
}

/** Prazo da Sefaz-SP para cancelar uma NFC-e autorizada. */
export const CANCEL_WINDOW_MS = 30 * 60_000;
/** Prazo para transmitir uma NFC-e emitida em contingência. */
export const CONTINGENCY_LIMIT_MS = 24 * 3_600_000;

/** Justificativa de cancelamento e contingência: a Sefaz exige de 15 a 255 caracteres. */
export const fiscalReason = (text: string, fallback: string) => {
  const reason = text.replace(/\s+/g, ' ').trim() || fallback;
  return (reason.length < 15 ? `${reason} - ${fallback}` : reason).slice(0, 255);
};

export function isValidCpf(value: string): boolean {
  const cpf = value.replace(/\D/g, '');
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const check = (length: number) => {
    const sum = [...cpf.slice(0, length)].reduce(
      (total, digit, index) => total + Number(digit) * (length + 1 - index),
      0,
    );
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(cpf[9]) && check(10) === Number(cpf[10]);
}
