import { assertValidBarcode } from './barcode.ts';
import { DomainError } from './errors.ts';
import type { ItemTaxes } from './fiscal/nfce.ts';

export interface Variant {
  id: string;
  sku: string;
  barcode: string;
  size: string;
  color: string;
  stock: number;
}

export interface Product {
  id: string;
  storeId: string;
  name: string;
  priceCents: number;
  active: boolean;
  /** Dados fiscais para a NFC-e; sem eles a peça vende, mas a nota não sai. */
  taxes: ItemTaxes | null;
  variants: Variant[];
  createdAt: string;
}

const hasDuplicates = (values: string[]) =>
  new Set(values.map((value) => value.toLowerCase())).size !== values.length;

export function assertValidProduct(product: Product): void {
  if (product.priceCents <= 0) {
    throw new DomainError('invalid', 'invalid_price', 'Informe o preço da peça.');
  }
  if (product.variants.length === 0) {
    throw new DomainError('invalid', 'no_variants', 'Cadastre ao menos um tamanho e cor.');
  }
  if (hasDuplicates(product.variants.map(({ size, color }) => `${size}|${color}`))) {
    throw new DomainError(
      'invalid',
      'duplicated_variant',
      'Há variações repetidas com o mesmo tamanho e cor.',
    );
  }
  if (hasDuplicates(product.variants.map(({ sku }) => sku))) {
    throw new DomainError('invalid', 'duplicated_sku', 'Há variações com o mesmo SKU.');
  }
  if (hasDuplicates(product.variants.map(({ barcode }) => barcode))) {
    throw new DomainError(
      'invalid',
      'duplicated_barcode',
      'Há variações com o mesmo código de barras.',
    );
  }
  for (const { barcode } of product.variants) assertValidBarcode(barcode);
}

export const describeVariant = (productName: string, { size, color }: Variant) =>
  `${productName} (${size}, ${color})`;
