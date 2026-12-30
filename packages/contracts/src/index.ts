import { z } from 'zod';

/* ------------------------------------------------------------------ básicos */

export const cents = z.number().int().nonnegative().max(100_000_000);
export const email = z.email('Informe um e-mail válido').max(120).toLowerCase();
const page = z.coerce.number().int().min(1).default(1);
const pageSize = (fallback: number) => z.coerce.number().int().min(1).max(100).default(fallback);

export interface PageOf<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string> };
}

/* ------------------------------------------------------------------ acesso */

export const signUpInput = z.object({
  storeName: z.string().trim().min(2, 'Informe o nome da loja').max(80),
  ownerName: z.string().trim().min(2, 'Informe seu nome').max(80),
  email,
  password: z.string().min(10, 'Use ao menos 10 caracteres').max(200),
});
export type SignUpInput = z.input<typeof signUpInput>;

export const signInInput = z.object({
  email,
  password: z.string().min(1, 'Informe a senha').max(200),
});
export type SignInInput = z.input<typeof signInInput>;

export type Role = 'owner' | 'cashier';
export interface OperatorDto {
  id: string;
  storeId: string;
  storeName: string;
  name: string;
  email: string;
  role: Role;
}

export const cashierInput = z.object({
  name: z.string().trim().min(2, 'Informe o nome').max(80),
  email,
  password: z.string().min(10, 'Use ao menos 10 caracteres').max(200),
});
export type CashierInput = z.input<typeof cashierInput>;

export interface TeamMemberDto {
  id: string;
  name: string;
  email: string;
  role: Role;
}

/* ------------------------------------------------------------------ peças */

export const variantInput = z.object({
  id: z.uuid().optional(),
  sku: z.string().trim().min(1, 'Informe o SKU').max(40),
  /** Vazio: o sistema gera um código para a etiqueta. */
  barcode: z.string().trim().max(32).default(''),
  size: z.string().trim().min(1, 'Informe o tamanho').max(12),
  color: z.string().trim().min(1, 'Informe a cor').max(40),
  stock: z.number().int().min(0).max(99_999),
});

/** Dados fiscais da peça para a NFC-e (Simples Nacional), definidos pelo contador. */
export const itemTaxesInput = z.object({
  ncm: z.string().regex(/^\d{8}$/, 'NCM tem 8 dígitos'),
  cfop: z.string().regex(/^\d{4}$/, 'CFOP tem 4 dígitos'),
  csosn: z.enum(['102', '103', '300', '400']),
  origin: z.enum(['0', '1', '2', '3', '4', '5', '6', '7', '8']),
  cest: z
    .string()
    .regex(/^(\d{7})?$/, 'CEST tem 7 dígitos')
    .transform((value) => value || null)
    .nullable(),
  pisCst: z.string().regex(/^\d{2}$/, 'CST tem 2 dígitos'),
  cofinsCst: z.string().regex(/^\d{2}$/, 'CST tem 2 dígitos'),
});
export type ItemTaxesInput = z.input<typeof itemTaxesInput>;

export const productInput = z.object({
  name: z.string().trim().min(2, 'Informe o nome da peça').max(120),
  priceCents: cents.min(1, 'Informe o preço'),
  active: z.boolean(),
  taxes: itemTaxesInput.nullable().default(null),
  variants: z.array(variantInput).min(1, 'Cadastre ao menos uma variação').max(100),
});
export type ProductInput = z.input<typeof productInput>;

export const productQuery = z.object({
  search: z.string().trim().max(80).optional(),
  page,
  pageSize: pageSize(30),
});

export interface VariantDto {
  id: string;
  sku: string;
  barcode: string;
  size: string;
  color: string;
  stock: number;
}
export interface ItemTaxesDto {
  ncm: string;
  cfop: string;
  csosn: '102' | '103' | '300' | '400';
  origin: '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
  cest: string | null;
  pisCst: string;
  cofinsCst: string;
}
export interface ProductDto {
  id: string;
  name: string;
  priceCents: number;
  active: boolean;
  taxes: ItemTaxesDto | null;
  variants: VariantDto[];
  createdAt: string;
}
export interface ScannedItemDto {
  product: ProductDto;
  variant: VariantDto;
}

/* ------------------------------------------------------------------ vendas */

export const PAYMENT_METHODS = ['cash', 'pix', 'debit', 'credit'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: 'Dinheiro',
  pix: 'Pix',
  debit: 'Débito',
  credit: 'Crédito',
};

export const saleInput = z
  .object({
    clientId: z.uuid(),
    items: z
      .array(z.object({ variantId: z.uuid(), quantity: z.number().int().min(1).max(999) }))
      .min(1, 'Passe ao menos uma peça')
      .max(200),
    discountCents: cents.default(0),
    method: z.enum(PAYMENT_METHODS),
    receivedCents: cents.nullable().default(null),
    /** CPF na nota, quando a pessoa pede. */
    customerCpf: z
      .string()
      .transform((value) => value.replace(/\D/g, ''))
      .pipe(z.string().regex(/^(\d{11})?$/, 'CPF tem 11 dígitos'))
      .optional(),
    /** Venda feita sem internet: a hora em que aconteceu no caixa. */
    offline: z.object({ soldAt: z.iso.datetime() }).optional(),
  })
  .refine(({ items }) => new Set(items.map(({ variantId }) => variantId)).size === items.length, {
    path: ['items'],
    message: 'Some as quantidades da mesma peça em uma linha só.',
  });
export type SaleInput = z.input<typeof saleInput>;

export const cancelSaleInput = z.object({ reason: z.string().trim().max(200).default('') });

/** Datas em ISO. O caixa calcula o começo e o fim do dia no fuso da loja. */
export const dateRangeQuery = z
  .object({ from: z.iso.datetime(), to: z.iso.datetime(), page, pageSize: pageSize(50) })
  .refine(({ from, to }) => from < to, { path: ['to'], message: 'Período inválido' });

export interface SaleItemDto {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  barcode: string;
  size: string;
  color: string;
  quantity: number;
  unitPriceCents: number;
  /** Unidades que não havia no estoque quando a venda sem internet chegou. */
  missing: number;
}
export interface SaleDto {
  id: string;
  number: number;
  status: 'completed' | 'canceled';
  offline: boolean;
  items: SaleItemDto[];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  payment: { method: PaymentMethod; receivedCents: number | null; changeCents: number };
  operator: { id: string; name: string };
  customerCpf: string | null;
  createdAt: string;
  canceledAt: string | null;
  cancelReason: string | null;
  /** NFC-e da venda; `null` quando a loja não emite ou a nota ainda não saiu. */
  nfce: NfceSummaryDto | null;
  /** Por que a NFC-e não saiu na hora (dados fiscais faltando, por exemplo). */
  nfceError?: string;
}
export interface SaleSummaryDto {
  salesCount: number;
  canceledCount: number;
  totalCents: number;
  itemsCount: number;
  byMethod: Record<PaymentMethod, number>;
}

/* ------------------------------------------------------------------ estoque */

export const ADJUSTMENT_KINDS = ['restock', 'loss', 'count'] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];
export type StockMovementKind = AdjustmentKind | 'sale' | 'sale_canceled' | 'external';

export const MOVEMENT_LABELS: Record<StockMovementKind, string> = {
  restock: 'Entrada de mercadoria',
  loss: 'Perda ou defeito',
  count: 'Contagem',
  sale: 'Venda no caixa',
  sale_canceled: 'Venda cancelada',
  external: 'Integração',
};

export const adjustmentInput = z
  .object({
    kind: z.enum(ADJUSTMENT_KINDS),
    note: z.string().trim().max(200).default(''),
    items: z
      .array(z.object({ variantId: z.uuid(), quantity: z.number().int().min(0).max(99_999) }))
      .min(1, 'Informe a quantidade de ao menos uma peça')
      .max(100),
  })
  .superRefine(({ kind, items }, context) => {
    if (new Set(items.map(({ variantId }) => variantId)).size !== items.length) {
      context.addIssue({ code: 'custom', path: ['items'], message: 'Há variações repetidas.' });
    }
    if (kind !== 'count' && items.some(({ quantity }) => quantity === 0)) {
      context.addIssue({ code: 'custom', path: ['items'], message: 'Informe ao menos 1 peça.' });
    }
  });
export type AdjustmentInput = z.input<typeof adjustmentInput>;

export const stockQuery = z.object({
  search: z.string().trim().max(80).optional(),
  lowOnly: z.stringbool().optional(),
  page,
  pageSize: pageSize(30),
});
export const movementQuery = z.object({
  variantId: z.uuid().optional(),
  page,
  pageSize: pageSize(20),
});

export interface StockItemDto {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  barcode: string;
  size: string;
  color: string;
  stock: number;
}
export interface StockMovementDto {
  id: string;
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  kind: StockMovementKind;
  change: number;
  stockAfter: number;
  reference: string;
  author: string;
  createdAt: string;
}

/* ------------------------------------------------------------------ integração */

export const integrationKeyInput = z.object({
  name: z.string().trim().min(2, 'Dê um nome, como "Loja virtual"').max(60),
});
export interface IntegrationKeyDto {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}
export interface CreatedIntegrationKeyDto {
  key: IntegrationKeyDto;
  /** Aparece só uma vez. */
  secret: string;
}

/** API pública para outros sistemas (v1). */
export const externalMovementInput = z.object({
  /** Identificador único do evento no outro sistema, como "pedido-123-item-1". */
  idempotencyKey: z.string().trim().min(1).max(120),
  code: z.string().trim().min(1).max(40),
  /** Negativo para venda, positivo para cancelamento ou devolução. */
  change: z
    .number()
    .int()
    .min(-9_999)
    .max(9_999)
    .refine((value) => value !== 0, 'Informe uma quantidade diferente de zero'),
});
/** Peça cadastrada em outro sistema. Os SKUs que o Balcão já conhece não são alterados. */
export const externalProductInput = productInput.pick({ name: true, priceCents: true }).extend({
  variants: z
    .array(variantInput.omit({ id: true }))
    .min(1)
    .max(100),
});
export interface ExternalProductResultDto {
  /** Quantas variações entraram agora; zero quando todas já existiam. */
  created: number;
}
export interface ExternalMovementResultDto {
  sku: string;
  stock: number;
  /** Quanto faltou: a venda externa pediu mais do que havia. */
  shortfall: number;
  replayed: boolean;
}
export interface ExternalStockDto {
  items: { sku: string; barcode: string; stock: number }[];
  total: number;
  page: number;
  pageSize: number;
}

/* ------------------------------------------------------------------ NFC-e */

export type NfceStatus = 'authorized' | 'contingency' | 'rejected' | 'canceled';
export const NFCE_STATUS_LABELS: Record<NfceStatus, string> = {
  authorized: 'NFC-e autorizada',
  contingency: 'NFC-e em contingência',
  rejected: 'NFC-e recusada',
  canceled: 'NFC-e cancelada',
};

export interface NfceSummaryDto {
  status: NfceStatus;
  environment: 1 | 2;
  series: number;
  number: number;
  accessKey: string;
  statusCode: string | null;
  statusMessage: string | null;
  protocolNumber: string | null;
  authorizedAt: string | null;
}

export interface FiscalEmitterDto {
  cnpj: string;
  stateRegistration: string;
  legalName: string;
  tradeName: string;
  address: {
    street: string;
    number: string;
    complement: string;
    district: string;
    cityCode: string;
    city: string;
    uf: 'SP';
    postalCode: string;
    phone: string;
  };
}

export interface DanfeDto {
  nfce: NfceSummaryDto & {
    emissionType: 1 | 9;
    issuedAt: string;
    qrCodeUrl: string;
    lookupUrl: string;
  };
  emitter: FiscalEmitterDto;
  sale: SaleDto;
}

const digitsOnly = (length: number, message: string) =>
  z
    .string()
    .transform((value) => value.replace(/\D/g, ''))
    .pipe(z.string().length(length, message));

export const fiscalSettingsInput = z.object({
  enabled: z.boolean(),
  environment: z.union([z.literal(1), z.literal(2)]),
  series: z.number().int().min(1).max(889),
  emitter: z.object({
    cnpj: digitsOnly(14, 'CNPJ tem 14 dígitos'),
    stateRegistration: z
      .string()
      .transform((value) => value.replace(/\D/g, ''))
      .pipe(z.string().min(2, 'Informe a inscrição estadual').max(14)),
    legalName: z.string().trim().min(2, 'Informe a razão social').max(60),
    tradeName: z.string().trim().max(60),
    address: z.object({
      street: z.string().trim().min(2, 'Informe a rua').max(60),
      number: z.string().trim().min(1, 'Informe o número').max(60),
      complement: z.string().trim().max(60),
      district: z.string().trim().min(2, 'Informe o bairro').max(60),
      cityCode: digitsOnly(7, 'Código IBGE tem 7 dígitos'),
      city: z.string().trim().min(2, 'Informe a cidade').max(60),
      uf: z.literal('SP'),
      postalCode: digitsOnly(8, 'CEP tem 8 dígitos'),
      phone: z.string().trim().max(20),
    }),
  }),
  cscId: z.string().regex(/^\d{1,6}$/, 'Identificador do CSC: até 6 dígitos'),
  /** Vazio mantém o token já guardado. */
  cscToken: z.string().trim().max(36).default(''),
  /** Ausente mantém o certificado já guardado. */
  certificate: z
    .object({
      base64: z.string().min(100, 'Envie o arquivo .pfx').max(40_000),
      password: z.string().min(1, 'Informe a senha do certificado').max(200),
    })
    .nullable()
    .default(null),
});
export type FiscalSettingsInput = z.input<typeof fiscalSettingsInput>;

export interface FiscalSettingsDto {
  enabled: boolean;
  environment: 1 | 2;
  series: number;
  emitter: FiscalEmitterDto;
  cscId: string;
  hasCscToken: boolean;
  certificate: { cnpj: string | null; validUntil: string } | null;
}
