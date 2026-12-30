import { createHash } from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import { SignedXml } from 'xml-crypto';
import { describe, expect, it } from 'vitest';
import { buildAccessKey, mod11 } from '../src/domain/fiscal/access-key.ts';
import {
  buildNfce,
  distributeDiscount,
  fiscalDateTime,
  HOMOLOGATION_TEXT,
  type NfceDraft,
} from '../src/domain/fiscal/nfce.ts';
import { serialize } from '../src/domain/fiscal/xml.ts';
import { openCertificate } from '../src/infrastructure/fiscal/certificate.ts';
import { signNfce } from '../src/infrastructure/fiscal/nfce-document.ts';
import { onlineQrCode } from '../src/infrastructure/fiscal/qrcode.ts';

import { TEST_CNPJ as CNPJ, testPfx } from './certificate.ts';

const draft = (changes: Partial<NfceDraft> = {}): NfceDraft => ({
  environment: 2,
  series: 1,
  number: 42,
  issuedAt: new Date('2026-12-29T17:11:00Z'),
  contingency: null,
  emitter: {
    cnpj: CNPJ,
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
      phone: '(19) 3600-0000',
    },
  },
  items: [
    {
      code: 'LEG-P',
      gtin: '7891234567895',
      description: 'Legging Fitness P Preto',
      quantity: 2,
      unitPriceCents: 12990,
      discountCents: 1000,
      taxes: {
        ncm: '61046200',
        cfop: '5102',
        csosn: '102',
        origin: '0',
        cest: null,
        pisCst: '49',
        cofinsCst: '49',
      },
    },
    {
      code: 'TOP-M',
      gtin: '2000000000015',
      description: 'Top & Cia <M>',
      quantity: 1,
      unitPriceCents: 7990,
      discountCents: 0,
      taxes: {
        ncm: '61149000',
        cfop: '5102',
        csosn: '102',
        origin: '0',
        cest: null,
        pisCst: '07',
        cofinsCst: '07',
      },
    },
  ],
  payments: [{ method: 'cash', amountCents: 40000 }],
  changeCents: 7030,
  consumer: null,
  technicalContact: null,
  softwareVersion: 'Balcao 0.1',
  ...changes,
});

describe('chave de acesso', () => {
  it('calcula o dígito verificador por módulo 11', () => {
    // Exemplo do Manual de Orientação do Contribuinte.
    expect(mod11('5206043300991100250655012000000780026730161')).toBe(5);
    const key = buildAccessKey({
      uf: '35',
      year: 2026,
      month: 12,
      cnpj: CNPJ,
      model: 65,
      series: 1,
      number: 42,
      emissionType: 1,
      code: '12345678',
    });
    expect(key).toHaveLength(44);
    expect(key.startsWith(`352612${CNPJ}650010000000421`)).toBe(true);
    expect(Number(key.at(-1))).toBe(mod11(key.slice(0, 43)));
  });
});

describe('montagem da NFC-e', () => {
  it('distribui o desconto e fecha os totais', () => {
    expect(distributeDiscount([25980, 7990], 1000)).toEqual([764, 236]);
    const { totalCents } = buildNfce(draft(), () => 1);
    expect(totalCents).toBe(32970);
  });

  it('segue as regras de homologação, GTIN interno e texto escapado', () => {
    const xml = serialize(buildNfce(draft(), () => 1).infNFe);
    expect(xml).toContain(`<xProd>${HOMOLOGATION_TEXT}</xProd>`);
    expect(xml).toContain('<cEAN>7891234567895</cEAN>');
    expect(xml).toContain('<cEAN>SEM GTIN</cEAN>');
    expect(xml).toContain(
      '<tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres>',
    );
    expect(xml).toContain('<vTroco>70.30</vTroco>');
    expect(xml).toContain('<vNF>329.70</vNF>');
    expect(xml).toContain('<PISOutr><CST>49</CST>');
    expect(xml).toContain('<PISNT><CST>07</CST></PISNT>');
    expect(xml).toContain(`<dhEmi>${fiscalDateTime(new Date('2026-12-29T17:11:00Z'))}</dhEmi>`);
    expect(fiscalDateTime(new Date('2026-12-29T17:11:00Z'))).toBe('2026-12-29T14:11:00-03:00');
    expect(xml).not.toMatch(/<\w+\/>/);
  });

  it('em produção usa a descrição real e marca o cartão como não integrado', () => {
    const xml = serialize(
      buildNfce(
        draft({
          environment: 1,
          payments: [{ method: 'debit', amountCents: 32970 }],
          changeCents: 0,
        }),
        () => 1,
      ).infNFe,
    );
    expect(xml).toContain('<xProd>Legging Fitness P Preto</xProd>');
    expect(xml).toContain('<xProd>Top &amp; Cia &lt;M&gt;</xProd>');
    expect(xml).toContain(
      '<detPag><tPag>04</tPag><vPag>329.70</vPag><card><tpIntegra>2</tpIntegra></card></detPag>',
    );
  });

  it('recusa pagamento que não fecha e peça sem NCM', () => {
    expect(() => buildNfce(draft({ changeCents: 0 }), () => 1)).toThrow(/pagamentos/);
    const [first, second] = draft().items;
    if (!first || !second) throw new Error('itens de teste');
    expect(() =>
      buildNfce(
        draft({ items: [{ ...first, taxes: { ...first.taxes, ncm: '' } }, second] }),
        () => 1,
      ),
    ).toThrow(/NCM/);
  });
});

describe('certificado e assinatura', () => {
  const password = 'senha-do-certificado';
  const certificate = openCertificate(testPfx(password), password);

  it('abre o A1, lê o CNPJ e recusa senha errada ou certificado vencido', () => {
    expect(certificate.cnpj).toBe(CNPJ);
    expect(() => openCertificate(testPfx(password), 'errada')).toThrow(/senha/);
    expect(() => openCertificate(testPfx(password, new Date(Date.now() - 1000)), password)).toThrow(
      /venceu/,
    );
  });

  it('gera assinatura que uma biblioteca independente confirma', () => {
    const signed = signNfce(draft(), certificate, { id: '000001', token: 'CSC-DE-TESTE' });
    const document = new DOMParser().parseFromString(signed.xml, 'text/xml');
    const signatureNode = document.getElementsByTagNameNS(
      'http://www.w3.org/2000/09/xmldsig#',
      'Signature',
    )[0];
    const verifier = new SignedXml({ publicCert: certificate.certificatePem });
    verifier.loadSignature(signatureNode as unknown as Parameters<SignedXml['loadSignature']>[0]);
    expect(verifier.checkSignature(signed.xml)).toBe(true);

    // Mexer em qualquer valor da nota invalida a assinatura.
    const tampered = signed.xml.replace('<vNF>329.70</vNF>', '<vNF>1.00</vNF>');
    const tamperedVerifier = new SignedXml({ publicCert: certificate.certificatePem });
    tamperedVerifier.loadSignature(
      signatureNode as unknown as Parameters<SignedXml['loadSignature']>[0],
    );
    const stillValid = (() => {
      try {
        return tamperedVerifier.checkSignature(tampered);
      } catch {
        return false;
      }
    })();
    expect(stillValid).toBe(false);
  });

  it('coloca infNFeSupl antes da assinatura e o QR Code com o hash do CSC', () => {
    const csc = { id: '000001', token: 'CSC-DE-TESTE' };
    const signed = signNfce(draft(), certificate, csc);
    expect(signed.xml.indexOf('<infNFeSupl>')).toBeLessThan(signed.xml.indexOf('<Signature'));
    const params = `${signed.accessKey}|2|2|1`;
    const hash = createHash('sha1').update(`${params}CSC-DE-TESTE`).digest('hex').toUpperCase();
    expect(signed.qrCodeUrl).toBe(
      `https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode?p=${params}|${hash}`,
    );
    expect(onlineQrCode(signed.accessKey, 2, csc)).toBe(signed.qrCodeUrl);
  });

  it('em contingência usa tpEmis 9, justificativa e QR Code off-line', () => {
    const signed = signNfce(
      draft({
        contingency: { since: new Date('2026-12-29T17:00:00Z'), reason: 'Sefaz fora do ar' },
      }),
      certificate,
      { id: '1', token: 'CSC' },
    );
    expect(signed.accessKey.at(34)).toBe('9');
    expect(signed.xml).toContain('<tpEmis>9</tpEmis>');
    expect(signed.xml).toContain('<xJust>Sefaz fora do ar</xJust>');
    expect(signed.qrCodeUrl).toMatch(/\?p=\d{44}\|2\|2\|29\|329\.70\|[0-9a-f]+\|1\|[0-9A-F]{40}$/);
  });
});

describe('configuração do servidor', () => {
  it('em produção exige a chave dos segredos e proíbe a Sefaz simulada', async () => {
    const { loadEnv } = await import('../src/infrastructure/config/env.ts');
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/FISCAL_SECRET_KEY/);
    const key = Buffer.alloc(32, 1).toString('base64');
    expect(() =>
      loadEnv({ NODE_ENV: 'production', FISCAL_SECRET_KEY: key, SEFAZ_SIMULATOR: 'true' }),
    ).toThrow(/simulador/);
    expect(loadEnv({ NODE_ENV: 'production', FISCAL_SECRET_KEY: key }).SEFAZ_SIMULATOR).toBe(false);
  });
});
