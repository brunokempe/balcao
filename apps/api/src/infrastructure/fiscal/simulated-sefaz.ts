import type { SefazGateway } from '../../application/ports/gateways.ts';

/**
 * Sefaz de mentira para desenvolvimento e demonstrações: autoriza tudo e devolve protocolos
 * inventados. A configuração recusa este simulador em produção.
 */
export function makeSimulatedSefaz(): SefazGateway {
  let protocol = 135_000_000_000_000;
  return {
    async authorize(document) {
      protocol += 1;
      const receivedAt = new Date().toISOString();
      return {
        kind: 'authorized',
        statusCode: '100',
        message: 'Autorizado o uso da NF-e (simulador)',
        protocolNumber: String(protocol),
        protocolXml: `<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>SIMULADOR</verAplic><chNFe>${document.accessKey}</chNFe><dhRecbto>${receivedAt}</dhRecbto><nProt>${protocol}</nProt><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e (simulador)</xMotivo></infProt></protNFe>`,
        receivedAt,
      };
    },
    async sendEvent() {
      return {
        kind: 'registered',
        statusCode: '135',
        message: 'Evento registrado (simulador)',
        eventXml: '<retEvento versao="1.00"><infEvento><cStat>135</cStat></infEvento></retEvento>',
      };
    },
  };
}
