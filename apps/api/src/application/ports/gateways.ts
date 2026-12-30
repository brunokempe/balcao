import type { FiscalSecrets, NfceDocument } from '../../domain/fiscal/document.ts';
import type { CancellationEvent } from '../../domain/fiscal/events.ts';
import type { Environment, NfceDraft } from '../../domain/fiscal/nfce.ts';

export type Clock = () => Date;

export interface TokenGenerator {
  id(): string;
  /** Segredo aleatório para sessões e chaves de integração. */
  token(): string;
  /** Só o hash vai para o banco: um vazamento do banco não entrega acessos válidos. */
  hash(token: string): string;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}

export interface Logger {
  error(details: object, message: string): void;
  warn(details: object, message: string): void;
}

/** NFC-e montada e assinada com o certificado da loja, ainda não enviada. */
export interface SignedNfce {
  accessKey: string;
  totalCents: number;
  xml: string;
  qrCodeUrl: string;
  lookupUrl: string;
}

/** Abre o certificado da loja e assina; nada aqui fala com a Sefaz. */
export interface NfceSigner {
  /** Lança erro de domínio se o arquivo ou a senha não servirem, ou se o certificado venceu. */
  inspectCertificate(secrets: Pick<FiscalSecrets, 'certificateBase64' | 'certificatePassword'>): {
    cnpj: string | null;
    validUntil: Date;
  };
  sign(draft: NfceDraft, secrets: FiscalSecrets, cscId: string): SignedNfce;
  signCancellation(event: CancellationEvent, secrets: FiscalSecrets): string;
}

export type AuthorizationResult =
  | {
      kind: 'authorized';
      statusCode: string;
      message: string;
      protocolNumber: string;
      protocolXml: string;
      receivedAt: string;
    }
  | { kind: 'rejected'; statusCode: string; message: string }
  /** Sem resposta, fora do ar ou em manutenção: emitir em contingência e tentar depois. */
  | { kind: 'unavailable'; message: string };

export type EventResult =
  | { kind: 'registered'; statusCode: string; message: string; eventXml: string }
  | { kind: 'rejected'; statusCode: string; message: string }
  | { kind: 'unavailable'; message: string };

/** Web services da Sefaz da UF da loja. */
export interface SefazGateway {
  authorize(
    document: Pick<NfceDocument, 'xml' | 'accessKey'>,
    secrets: FiscalSecrets,
    environment: Environment,
  ): Promise<AuthorizationResult>;
  sendEvent(
    signedEventXml: string,
    secrets: FiscalSecrets,
    environment: Environment,
  ): Promise<EventResult>;
}
