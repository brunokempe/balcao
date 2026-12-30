import type { Environment } from './nfce.ts';
import { fiscalDateTime } from './nfce.ts';
import { el, fiscalText, type XmlElement } from './xml.ts';

const EVENT_VERSION = '1.00';
const CANCELLATION = '110111';

export interface CancellationEvent {
  accessKey: string;
  cnpj: string;
  environment: Environment;
  protocolNumber: string;
  reason: string;
  at: Date;
}

/** Evento de cancelamento (110111) da NFC-e, ainda sem assinatura. */
export function buildCancellation(event: CancellationEvent): XmlElement {
  const sequence = '01';
  return el(
    'infEvento',
    [
      el('cOrgao', event.accessKey.slice(0, 2)),
      el('tpAmb', String(event.environment)),
      el('CNPJ', event.cnpj.replace(/\D/g, '')),
      el('chNFe', event.accessKey),
      el('dhEvento', fiscalDateTime(event.at)),
      el('tpEvento', CANCELLATION),
      el('nSeqEvento', '1'),
      el('verEvento', EVENT_VERSION),
      el(
        'detEvento',
        [
          el('descEvento', 'Cancelamento'),
          el('nProt', event.protocolNumber),
          el('xJust', fiscalText(event.reason, 255)),
        ],
        [['versao', EVENT_VERSION]],
      ),
    ],
    [['Id', `ID${CANCELLATION}${event.accessKey}${sequence}`]],
  );
}
