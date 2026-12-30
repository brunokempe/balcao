import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  makeSefazGateway,
  type SoapTransport,
} from '../src/infrastructure/fiscal/sefaz-gateway.ts';
import { TEST_CNPJ, testPfx } from './certificate.ts';
import { PASSWORD, legging, sale, startApi, type Api, type StoreClient } from './support.ts';

type Mode = 'authorize' | 'reject' | 'down';

/** Sefaz-SP simulada: responde no formato SOAP real, para testar também a leitura das respostas. */
function fakeSefaz() {
  const state = {
    mode: 'authorize' as Mode,
    received: [] as string[],
    protocol: 135_260_000_000_000,
  };
  const transport: SoapTransport = async (url, body) => {
    state.received.push(body);
    if (state.mode === 'down') throw new Error('connect ETIMEDOUT');
    const soap = (content: string) =>
      `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeResultMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/x">${content}</nfeResultMsg></soap:Body></soap:Envelope>`;
    if (url.endsWith('NFeRecepcaoEvento4.asmx')) {
      return {
        status: 200,
        body: soap(
          `<retEnvEvento versao="1.00"><cStat>128</cStat><xMotivo>Lote de Evento Processado</xMotivo><retEvento versao="1.00"><infEvento><cStat>135</cStat><xMotivo>Evento registrado e vinculado a NF-e</xMotivo><nProt>135260000009999</nProt></infEvento></retEvento></retEnvEvento>`,
        ),
      };
    }
    const key = body.match(/Id="NFe(\d{44})"/)?.[1] ?? '';
    const [code, reason] =
      state.mode === 'reject'
        ? ['778', 'Rejeicao: Informado NCM inexistente']
        : ['100', 'Autorizado o uso da NF-e'];
    state.protocol += 1;
    return {
      status: 200,
      body: soap(
        `<retEnviNFe versao="4.00"><tpAmb>2</tpAmb><cStat>104</cStat><xMotivo>Lote processado</xMotivo><protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><chNFe>${key}</chNFe><dhRecbto>${new Date().toISOString()}</dhRecbto>${code === '100' ? `<nProt>${state.protocol}</nProt>` : ''}<cStat>${code}</cStat><xMotivo>${reason}</xMotivo></infProt></protNFe></retEnviNFe>`,
      ),
    };
  };
  return { state, gateway: makeSefazGateway(transport) };
}

const TAXES = {
  ncm: '61046200',
  cfop: '5102',
  csosn: '102',
  origin: '0',
  cest: '',
  pisCst: '49',
  cofinsCst: '49',
};

const CERT_PASSWORD = 'senha-do-a1';
let pfxBase64: string;
beforeAll(() => {
  pfxBase64 = testPfx(CERT_PASSWORD).toString('base64');
});

const settings = (changes: Record<string, unknown> = {}) => ({
  enabled: true,
  environment: 2,
  series: 1,
  emitter: {
    cnpj: '12.345.678/0001-95',
    stateRegistration: '123.456.789.110',
    legalName: 'Loja Teste Ltda',
    tradeName: 'Loja Teste',
    address: {
      street: 'Rua Silva Jardim',
      number: '100',
      complement: '',
      district: 'Centro',
      cityCode: '3549102',
      city: 'São João da Boa Vista',
      uf: 'SP',
      postalCode: '13870-000',
      phone: '',
    },
  },
  cscId: '000001',
  cscToken: 'CSC-HOMOLOGACAO',
  certificate: { base64: pfxBase64, password: CERT_PASSWORD },
  ...changes,
});

let api: Api;
let store: StoreClient;
let sefaz: ReturnType<typeof fakeSefaz>;
let now: Date;

async function open() {
  sefaz = fakeSefaz();
  now = new Date();
  api = await startApi({ sefaz: sefaz.gateway, clock: () => now });
  store = await api.openStore('dona@lojaum.test', 'Loja Um');
  const configured = await store.call('PUT', '/fiscal/settings', settings());
  expect(configured.statusCode).toBe(200);
  const product = (await store.call('POST', '/products', { ...legging(), taxes: TAXES })).json();
  return product.variants[0].id as string;
}
afterEach(() => api.close());

describe('configuração fiscal', () => {
  it('guarda o certificado sem nunca devolver segredo', async () => {
    await open();
    const response = await store.call('GET', '/fiscal/settings');
    expect(response.json()).toMatchObject({
      enabled: true,
      hasCscToken: true,
      certificate: { cnpj: TEST_CNPJ },
    });
    expect(response.body).not.toContain(pfxBase64.slice(0, 40));
    expect(response.body).not.toContain(CERT_PASSWORD);
    expect(response.body).not.toContain('CSC-HOMOLOGACAO');
  });

  it('recusa certificado de outro CNPJ, senha errada e ligar sem certificado', async () => {
    api = await startApi();
    store = await api.openStore('dona@lojaum.test');
    const otherCnpj = settings({ emitter: { ...settings().emitter, cnpj: '11.222.333/0001-81' } });
    expect((await store.call('PUT', '/fiscal/settings', otherCnpj)).json().error.code).toBe(
      'certificate_cnpj',
    );
    const wrongPassword = settings({ certificate: { base64: pfxBase64, password: 'errada' } });
    expect((await store.call('PUT', '/fiscal/settings', wrongPassword)).json().error.code).toBe(
      'invalid_certificate',
    );
    const noCertificate = settings({ certificate: null });
    expect((await store.call('PUT', '/fiscal/settings', noCertificate)).json().error.code).toBe(
      'fiscal_incomplete',
    );
  });

  it('só quem é dono vê e muda a configuração fiscal', async () => {
    await open();
    await store.call('POST', '/team', { name: 'Ana', email: 'ana@um.test', password: PASSWORD });
    const login = await api.app.inject({
      method: 'POST',
      url: '/api/auth/session',
      payload: { email: 'ana@um.test', password: PASSWORD },
    });
    const cookies = Object.fromEntries(login.cookies.map(({ name, value }) => [name, value]));
    expect((await api.app.inject({ url: '/api/fiscal/settings', cookies })).statusCode).toBe(403);
  });
});

describe('emissão da NFC-e', () => {
  it('sai autorizada junto com a venda, numerada, com DANFE e XML do contador', async () => {
    const variantId = await open();
    const first = await store.call(
      'POST',
      '/sales',
      sale([{ variantId, quantity: 1 }], { customerCpf: '529.982.247-25' }),
    );
    expect(first.statusCode).toBe(201);
    expect(first.json().nfce).toMatchObject({ status: 'authorized', number: 1, series: 1 });
    expect(sefaz.state.received[0]).toContain('<CPF>52998224725</CPF>');
    expect(sefaz.state.received[0]).toContain('<indSinc>1</indSinc>');

    const second = await store.call('POST', '/sales', sale([{ variantId, quantity: 1 }]));
    expect(second.json().nfce.number).toBe(2);

    const danfe = (await store.call('GET', `/sales/${first.json().id}/danfe`)).json();
    expect(danfe.nfce.qrCodeUrl).toContain('homologacao.nfce.fazenda.sp.gov.br/qrcode?p=');
    expect(danfe.emitter.legalName).toBe('Loja Teste Ltda');

    const xml = await store.call('GET', `/sales/${first.json().id}/nfce.xml`);
    expect(xml.headers['content-type']).toContain('application/xml');
    expect(xml.body).toMatch(
      /^<\?xml[^>]*><nfeProc xmlns="http:\/\/www.portalfiscal.inf.br\/nfe" versao="4.00"><NFe/,
    );
    expect(xml.body).toContain('<cStat>100</cStat>');
  });

  it('peça sem dados fiscais: a venda vale, a nota espera a correção', async () => {
    const variantId = await open();
    const product = (await store.call('GET', '/products')).json().items[0];
    await store.call('PUT', `/products/${product.id}`, {
      ...legging(),
      taxes: null,
      variants: product.variants,
    });
    const response = await store.call('POST', '/sales', sale([{ variantId, quantity: 1 }]));
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      nfce: null,
      nfceError: expect.stringContaining('NCM'),
    });

    await store.call('PUT', `/products/${product.id}`, {
      ...legging(),
      taxes: TAXES,
      variants: product.variants,
    });
    const retried = await store.call('POST', `/sales/${response.json().id}/nfce`);
    expect(retried.json().nfce.status).toBe('authorized');
  });

  it('recusada pela Sefaz: guarda o motivo e emite de novo com o mesmo número', async () => {
    const variantId = await open();
    sefaz.state.mode = 'reject';
    const response = await store.call('POST', '/sales', sale([{ variantId, quantity: 1 }]));
    expect(response.json().nfce).toMatchObject({
      status: 'rejected',
      statusCode: '778',
      statusMessage: 'Rejeicao: Informado NCM inexistente',
    });
    sefaz.state.mode = 'authorize';
    const retried = (await store.call('POST', `/sales/${response.json().id}/nfce`)).json();
    expect(retried.nfce).toMatchObject({ status: 'authorized', number: 1 });
  });

  it('Sefaz fora do ar: sai em contingência e é transmitida depois', async () => {
    const variantId = await open();
    sefaz.state.mode = 'down';
    const response = await store.call('POST', '/sales', sale([{ variantId, quantity: 1 }]));
    const nfce = response.json().nfce;
    expect(nfce.status).toBe('contingency');
    expect(nfce.accessKey.at(34)).toBe('9');
    const danfe = (await store.call('GET', `/sales/${response.json().id}/danfe`)).json();
    expect(danfe.nfce.emissionType).toBe(9);

    sefaz.state.mode = 'authorize';
    await api.services.fiscal.transmitPending();
    const after = (await store.call('GET', `/sales/${response.json().id}`)).json();
    expect(after.nfce).toMatchObject({ status: 'authorized', accessKey: nfce.accessKey });
  });
});

describe('cancelamento', () => {
  it('cancela na Sefaz dentro de 30 minutos e devolve as peças', async () => {
    const variantId = await open();
    const { id } = (await store.call('POST', '/sales', sale([{ variantId, quantity: 2 }]))).json();
    const canceled = await store.call('POST', `/sales/${id}/cancel`, {
      reason: 'Cliente desistiu',
    });
    expect(canceled.json()).toMatchObject({ status: 'canceled', nfce: { status: 'canceled' } });
    const event = sefaz.state.received.at(-1) ?? '';
    expect(event).toContain('<tpEvento>110111</tpEvento>');
    expect(event).toMatch(/<xJust>.{15,}<\/xJust>/);
    expect(event).toContain('<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">');
    const product = (await store.call('GET', '/products')).json().items[0];
    expect(product.variants[0].stock).toBe(3);
  });

  it('depois de 30 minutos a Sefaz não cancela, então a venda continua', async () => {
    const variantId = await open();
    const { id } = (await store.call('POST', '/sales', sale([{ variantId, quantity: 1 }]))).json();
    now = new Date(now.getTime() + 31 * 60_000);
    const refused = await store.call('POST', `/sales/${id}/cancel`, {});
    expect(refused.json().error.code).toBe('nfce_cancel_window');
    expect((await store.call('GET', `/sales/${id}`)).json().status).toBe('completed');
  });
});
