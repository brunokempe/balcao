import { DomainError } from '../errors.ts';
import { accessCode, buildAccessKey } from './access-key.ts';
import { el, fiscalText, opt, type XmlElement } from './xml.ts';

/*
 * Montagem da NFC-e (modelo 65, leiaute 4.00) para empresas do Simples Nacional (CRT 1).
 * A ordem dos campos segue o schema: a Sefaz rejeita o XML se um grupo vier fora de lugar.
 * Regime Normal e o grupo IBS/CBS da reforma (exigido do Simples só a partir de 2027) ficam
 * para uma próxima etapa.
 */

export const NFE_NAMESPACE = 'http://www.portalfiscal.inf.br/nfe';
const LAYOUT_VERSION = '4.00';
/** Texto exigido no primeiro item e no destinatário quando a nota é de teste (homologação). */
export const HOMOLOGATION_TEXT =
  'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
const SAO_PAULO_OFFSET = '-03:00';

export type Environment = 1 | 2;
export type FiscalPaymentMethod = 'cash' | 'pix' | 'debit' | 'credit';

export interface FiscalEmitter {
  cnpj: string;
  /** Inscrição estadual, só dígitos. */
  stateRegistration: string;
  legalName: string;
  tradeName: string;
  address: {
    street: string;
    number: string;
    complement: string;
    district: string;
    /** Código IBGE do município, 7 dígitos (São João da Boa Vista = 3549102). */
    cityCode: string;
    city: string;
    uf: 'SP';
    postalCode: string;
    phone: string;
  };
}

/** Dados fiscais de cada peça, definidos pelo contador da loja. */
export interface ItemTaxes {
  ncm: string;
  cfop: string;
  /** CSOSN do Simples Nacional; 102, 103, 300 e 400 usam o grupo ICMSSN102. */
  csosn: '102' | '103' | '300' | '400';
  /** Origem da mercadoria: 0 = nacional. */
  origin: '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
  cest: string | null;
  pisCst: string;
  cofinsCst: string;
}

export interface NfceItem {
  code: string;
  /** GTIN registrado; códigos internos (prefixo 2) vão como "SEM GTIN". */
  gtin: string | null;
  description: string;
  quantity: number;
  unitPriceCents: number;
  discountCents: number;
  taxes: ItemTaxes;
}

export interface NfceDraft {
  environment: Environment;
  series: number;
  number: number;
  issuedAt: Date;
  /** Preenchido quando a Sefaz está fora: a nota sai em contingência off-line (tpEmis 9). */
  contingency: { since: Date; reason: string } | null;
  emitter: FiscalEmitter;
  items: NfceItem[];
  payments: { method: FiscalPaymentMethod; amountCents: number }[];
  changeCents: number;
  consumer: { cpf: string; name: string | null } | null;
  /** Empresa que fez o sistema, exigida no grupo infRespTec. */
  technicalContact: { cnpj: string; name: string; email: string; phone: string } | null;
  softwareVersion: string;
}

export interface BuiltNfce {
  accessKey: string;
  totalCents: number;
  infNFe: XmlElement;
}

const UF_CODES = { SP: '35' } as const;
const PAYMENT_CODES: Record<FiscalPaymentMethod, string> = {
  cash: '01',
  credit: '03',
  debit: '04',
  /** 17 = Pix dinâmico (cobrado na maquininha). */
  pix: '17',
};
const CARD_METHODS = new Set<FiscalPaymentMethod>(['credit', 'debit', 'pix']);

const money = (cents: number) => (cents / 100).toFixed(2);
const quantity = (value: number) => value.toFixed(4);
const digits = (value: string) => value.replace(/\D/g, '');

/** Data com o fuso de Brasília, como a Sefaz exige: 2026-12-29T14:11:00-03:00. */
export function fiscalDateTime(date: Date): string {
  const local = new Date(date.getTime() - 3 * 3_600_000);
  return `${local.toISOString().slice(0, 19)}${SAO_PAULO_OFFSET}`;
}

/** Divide o desconto da venda entre os itens, proporcional ao valor; a sobra vai no último. */
export function distributeDiscount(grossCents: number[], discountCents: number): number[] {
  const total = grossCents.reduce((sum, value) => sum + value, 0);
  if (discountCents === 0 || total === 0) return grossCents.map(() => 0);
  const shares = grossCents.map((value) => Math.floor((value * discountCents) / total));
  const rest = discountCents - shares.reduce((sum, value) => sum + value, 0);
  shares[shares.length - 1] = (shares.at(-1) ?? 0) + rest;
  return shares;
}

const isRegisteredGtin = (gtin: string | null) =>
  gtin !== null && /^\d{8,14}$/.test(gtin) && !gtin.startsWith('2');

function taxesGroup(taxes: ItemTaxes) {
  const pis = (cst: string) =>
    Number(cst) >= 49
      ? el('PISOutr', [el('CST', cst), el('vBC', '0.00'), el('pPIS', '0.0000'), el('vPIS', '0.00')])
      : el('PISNT', el('CST', cst));
  const cofins = (cst: string) =>
    Number(cst) >= 49
      ? el('COFINSOutr', [
          el('CST', cst),
          el('vBC', '0.00'),
          el('pCOFINS', '0.0000'),
          el('vCOFINS', '0.00'),
        ])
      : el('COFINSNT', el('CST', cst));
  return el('imposto', [
    el('ICMS', el('ICMSSN102', [el('orig', taxes.origin), el('CSOSN', taxes.csosn)])),
    el('PIS', pis(taxes.pisCst)),
    el('COFINS', cofins(taxes.cofinsCst)),
  ]);
}

function itemGroup(item: NfceItem, index: number, environment: Environment) {
  const grossCents = item.quantity * item.unitPriceCents;
  const gtin = isRegisteredGtin(item.gtin) ? (item.gtin ?? '') : 'SEM GTIN';
  const description =
    environment === 2 && index === 0 ? HOMOLOGATION_TEXT : fiscalText(item.description, 120);
  return el(
    'det',
    [
      el('prod', [
        el('cProd', fiscalText(item.code, 60)),
        el('cEAN', gtin),
        el('xProd', description),
        el('NCM', item.taxes.ncm),
        opt('CEST', item.taxes.cest),
        el('CFOP', item.taxes.cfop),
        el('uCom', 'UN'),
        el('qCom', quantity(item.quantity)),
        el('vUnCom', money(item.unitPriceCents)),
        el('vProd', money(grossCents)),
        el('cEANTrib', gtin),
        el('uTrib', 'UN'),
        el('qTrib', quantity(item.quantity)),
        el('vUnTrib', money(item.unitPriceCents)),
        item.discountCents > 0 && el('vDesc', money(item.discountCents)),
        el('indTot', '1'),
      ]),
      taxesGroup(item.taxes),
    ],
    [['nItem', String(index + 1)]],
  );
}

function assertConsistent(draft: NfceDraft, totalCents: number) {
  const paid = draft.payments.reduce((sum, { amountCents }) => sum + amountCents, 0);
  if (draft.items.length === 0 || draft.items.length > 990) {
    throw new DomainError('invalid', 'nfce_items', 'A NFC-e precisa ter de 1 a 990 itens.');
  }
  if (paid - draft.changeCents !== totalCents) {
    throw new DomainError(
      'invalid',
      'nfce_payment',
      'A soma dos pagamentos menos o troco precisa ser igual ao total da nota.',
    );
  }
  for (const { taxes } of draft.items) {
    if (!/^\d{8}$/.test(taxes.ncm) || !/^\d{4}$/.test(taxes.cfop)) {
      throw new DomainError(
        'invalid',
        'nfce_taxes',
        'Cada peça precisa de NCM (8 dígitos) e CFOP (4 dígitos), definidos pelo contador.',
      );
    }
  }
}

/** Monta o grupo infNFe. A assinatura e o QR Code vêm depois, na infraestrutura. */
export function buildNfce(draft: NfceDraft, random: () => number): BuiltNfce {
  const { emitter, environment } = draft;
  const emissionType = draft.contingency ? 9 : 1;
  const code = accessCode(draft.number, random);
  const accessKey = buildAccessKey({
    uf: UF_CODES[emitter.address.uf],
    year: Number(fiscalDateTime(draft.issuedAt).slice(0, 4)),
    month: Number(fiscalDateTime(draft.issuedAt).slice(5, 7)),
    cnpj: digits(emitter.cnpj),
    model: 65,
    series: draft.series,
    number: draft.number,
    emissionType,
    code,
  });

  const grossCents = draft.items.reduce(
    (sum, item) => sum + item.quantity * item.unitPriceCents,
    0,
  );
  const discountCents = draft.items.reduce((sum, item) => sum + item.discountCents, 0);
  const totalCents = grossCents - discountCents;
  assertConsistent(draft, totalCents);

  const ide = el('ide', [
    el('cUF', UF_CODES[emitter.address.uf]),
    el('cNF', code),
    el('natOp', 'VENDA'),
    el('mod', '65'),
    el('serie', String(draft.series)),
    el('nNF', String(draft.number)),
    el('dhEmi', fiscalDateTime(draft.issuedAt)),
    el('tpNF', '1'),
    el('idDest', '1'),
    el('cMunFG', emitter.address.cityCode),
    el('tpImp', '4'),
    el('tpEmis', String(emissionType)),
    el('cDV', accessKey.slice(-1)),
    el('tpAmb', String(environment)),
    el('finNFe', '1'),
    el('indFinal', '1'),
    el('indPres', '1'),
    el('procEmi', '0'),
    el('verProc', fiscalText(draft.softwareVersion, 20)),
    draft.contingency && el('dhCont', fiscalDateTime(draft.contingency.since)),
    draft.contingency && el('xJust', fiscalText(draft.contingency.reason, 256).padEnd(15, '.')),
  ]);

  const address = emitter.address;
  const emit = el('emit', [
    el('CNPJ', digits(emitter.cnpj)),
    el('xNome', fiscalText(emitter.legalName, 60)),
    opt('xFant', fiscalText(emitter.tradeName, 60)),
    el('enderEmit', [
      el('xLgr', fiscalText(address.street, 60)),
      el('nro', fiscalText(address.number, 60)),
      opt('xCpl', fiscalText(address.complement, 60)),
      el('xBairro', fiscalText(address.district, 60)),
      el('cMun', address.cityCode),
      el('xMun', fiscalText(address.city, 60)),
      el('UF', address.uf),
      el('CEP', digits(address.postalCode)),
      el('cPais', '1058'),
      el('xPais', 'BRASIL'),
      opt('fone', digits(address.phone)),
    ]),
    el('IE', digits(emitter.stateRegistration)),
    el('CRT', '1'),
  ]);

  const consumerName =
    environment === 2
      ? HOMOLOGATION_TEXT
      : draft.consumer?.name && fiscalText(draft.consumer.name, 60);
  const dest =
    draft.consumer &&
    el('dest', [
      el('CPF', digits(draft.consumer.cpf)),
      opt('xNome', consumerName || null),
      el('indIEDest', '9'),
    ]);

  const total = el(
    'total',
    el('ICMSTot', [
      el('vBC', '0.00'),
      el('vICMS', '0.00'),
      el('vICMSDeson', '0.00'),
      el('vFCP', '0.00'),
      el('vBCST', '0.00'),
      el('vST', '0.00'),
      el('vFCPST', '0.00'),
      el('vFCPSTRet', '0.00'),
      el('vProd', money(grossCents)),
      el('vFrete', '0.00'),
      el('vSeg', '0.00'),
      el('vDesc', money(discountCents)),
      el('vII', '0.00'),
      el('vIPI', '0.00'),
      el('vIPIDevol', '0.00'),
      el('vPIS', '0.00'),
      el('vCOFINS', '0.00'),
      el('vOutro', '0.00'),
      el('vNF', money(totalCents)),
    ]),
  );

  const pag = el('pag', [
    ...draft.payments.map(({ method, amountCents }) =>
      el('detPag', [
        el('tPag', PAYMENT_CODES[method]),
        el('vPag', money(amountCents)),
        // Pagamento na maquininha sem integração com o caixa: tpIntegra 2.
        CARD_METHODS.has(method) && el('card', el('tpIntegra', '2')),
      ]),
    ),
    draft.changeCents > 0 && el('vTroco', money(draft.changeCents)),
  ]);

  const tech = draft.technicalContact;
  const infNFe = el(
    'infNFe',
    [
      ide,
      emit,
      dest,
      ...draft.items.map((item, index) => itemGroup(item, index, environment)),
      total,
      el('transp', el('modFrete', '9')),
      pag,
      tech &&
        el('infRespTec', [
          el('CNPJ', digits(tech.cnpj)),
          el('xContato', fiscalText(tech.name, 60)),
          el('email', fiscalText(tech.email, 60)),
          el('fone', digits(tech.phone)),
        ]),
    ],
    [
      ['Id', `NFe${accessKey}`],
      ['versao', LAYOUT_VERSION],
    ],
  );

  return { accessKey, totalCents, infNFe };
}
