import { request } from 'node:https';
import type {
  AuthorizationResult,
  EventResult,
  SefazGateway,
} from '../../application/ports/gateways.ts';
import type { FiscalSecrets } from '../../domain/fiscal/document.ts';
import { NFE_NAMESPACE, type Environment } from '../../domain/fiscal/nfce.ts';

/*
 * Web services da NFC-e na Sefaz-SP (leiaute 4.00, SOAP 1.2), com o certificado A1 da loja na
 * conexão TLS. Os endereços seguem a página oficial da Sefaz-SP; confirme antes da produção.
 */

type Service = 'NFeAutorizacao4' | 'NFeRecepcaoEvento4';

export const SP_ENDPOINTS: Record<Environment, string> = {
  1: 'https://nfce.fazenda.sp.gov.br/ws',
  2: 'https://homologacao.nfce.fazenda.sp.gov.br/ws',
};

/** Autorizada (100) ou autorizada fora do prazo (150), como na tabela de códigos do MOC. */
const AUTHORIZED = new Set(['100', '150']);
/** Evento registrado e vinculado (135), registrado (136) ou cancelamento fora do prazo (155). */
const EVENT_REGISTERED = new Set(['135', '136', '155']);
/** Serviço paralisado momentaneamente (108) ou sem previsão (109). */
const SERVICE_DOWN = new Set(['108', '109']);
const TIMEOUT_MS = 10_000;

export interface SoapResponse {
  status: number;
  body: string;
}

/** Envio HTTP; nos testes, uma Sefaz simulada toma o lugar da rede. */
export type SoapTransport = (
  url: string,
  body: string,
  certificate: { pfx: Buffer; passphrase: string },
) => Promise<SoapResponse>;

export const httpsTransport: SoapTransport = (url, body, { pfx, passphrase }) =>
  new Promise((resolve, reject) => {
    const call = request(
      url,
      {
        method: 'POST',
        pfx,
        passphrase,
        headers: {
          'content-type': 'application/soap+xml; charset=utf-8',
          'content-length': Buffer.byteLength(body),
        },
        timeout: TIMEOUT_MS,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    call.on('timeout', () => call.destroy(new Error('Sefaz não respondeu a tempo')));
    call.on('error', reject);
    call.end(body);
  });

const envelope = (service: Service, content: string) =>
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body>' +
  `<nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/${service}">${content}</nfeDadosMsg>` +
  '</soap12:Body></soap12:Envelope>';

/** Primeiro valor de uma tag simples; as respostas da Sefaz têm estrutura fixa e conhecida. */
const tag = (xml: string, name: string) =>
  xml.match(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${name}>`))?.[1] ?? null;
const block = (xml: string, name: string) =>
  xml.match(new RegExp(`<(?:\\w+:)?${name}[\\s>][\\s\\S]*?</(?:\\w+:)?${name}>`))?.[0] ?? null;

const batchId = () => String(Date.now()).slice(-15);

export function makeSefazGateway(transport: SoapTransport = httpsTransport): SefazGateway {
  async function call(
    service: Service,
    content: string,
    secrets: FiscalSecrets,
    environment: Environment,
  ): Promise<string | { unavailable: string }> {
    try {
      const response = await transport(
        `${SP_ENDPOINTS[environment]}/${service}.asmx`,
        envelope(service, content),
        {
          pfx: Buffer.from(secrets.certificateBase64, 'base64'),
          passphrase: secrets.certificatePassword,
        },
      );
      if (response.status >= 500 && !response.body.includes('cStat')) {
        return { unavailable: `Sefaz respondeu ${response.status}` };
      }
      return response.body;
    } catch (error) {
      return {
        unavailable: error instanceof Error ? error.message : 'Falha de conexão com a Sefaz',
      };
    }
  }

  return {
    async authorize(document, secrets, environment): Promise<AuthorizationResult> {
      // Envio síncrono (indSinc 1): a NFC-e precisa da resposta na hora, com a cliente no caixa.
      const content =
        `<enviNFe xmlns="${NFE_NAMESPACE}" versao="4.00"><idLote>${batchId()}</idLote>` +
        `<indSinc>1</indSinc>${document.xml}</enviNFe>`;
      const body = await call('NFeAutorizacao4', content, secrets, environment);
      if (typeof body !== 'string') return { kind: 'unavailable', message: body.unavailable };

      const batchCode = tag(body, 'cStat') ?? '';
      if (SERVICE_DOWN.has(batchCode)) {
        return { kind: 'unavailable', message: tag(body, 'xMotivo') ?? 'Sefaz fora do ar' };
      }
      const protocol = block(body, 'protNFe');
      const statusCode = (protocol && tag(protocol, 'cStat')) || batchCode;
      const message =
        (protocol && tag(protocol, 'xMotivo')) || tag(body, 'xMotivo') || 'Sem motivo';
      if (protocol && AUTHORIZED.has(statusCode)) {
        return {
          kind: 'authorized',
          statusCode,
          message,
          protocolNumber: tag(protocol, 'nProt') ?? '',
          protocolXml: protocol,
          receivedAt: tag(protocol, 'dhRecbto') ?? '',
        };
      }
      if (!statusCode) return { kind: 'unavailable', message: 'Resposta da Sefaz sem código' };
      return { kind: 'rejected', statusCode, message };
    },

    async sendEvent(signedEventXml, secrets, environment): Promise<EventResult> {
      const content =
        `<envEvento xmlns="${NFE_NAMESPACE}" versao="1.00"><idLote>${batchId()}</idLote>` +
        `${signedEventXml}</envEvento>`;
      const body = await call('NFeRecepcaoEvento4', content, secrets, environment);
      if (typeof body !== 'string') return { kind: 'unavailable', message: body.unavailable };
      const result = block(body, 'retEvento');
      const statusCode = (result && tag(result, 'cStat')) || tag(body, 'cStat') || '';
      const message = (result && tag(result, 'xMotivo')) || tag(body, 'xMotivo') || 'Sem motivo';
      if (SERVICE_DOWN.has(statusCode)) return { kind: 'unavailable', message };
      if (result && EVENT_REGISTERED.has(statusCode)) {
        return { kind: 'registered', statusCode, message, eventXml: result };
      }
      return { kind: 'rejected', statusCode, message };
    },
  };
}
