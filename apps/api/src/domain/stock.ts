import { DomainError } from './errors.ts';

/**
 * - `sale` e `sale_canceled`: vendas do caixa e o estorno do cancelamento.
 * - `restock`, `loss` e `count`: ajustes feitos à mão (entrada, perda, contagem).
 * - `external`: movimento vindo de uma integração, como a loja virtual.
 */
export type StockMovementKind =
  'sale' | 'sale_canceled' | 'restock' | 'loss' | 'count' | 'external';
export type ManualMovementKind = 'restock' | 'loss' | 'count';

export const LOW_STOCK_THRESHOLD = 3;

export interface StockItem {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  barcode: string;
  size: string;
  color: string;
  stock: number;
}

export interface StockMovement {
  id: string;
  storeId: string;
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  kind: StockMovementKind;
  /** Positivo entrou, negativo saiu. */
  change: number;
  stockAfter: number;
  /** Venda, chave da integração ou observação de quem ajustou. */
  reference: string;
  author: string;
  createdAt: string;
}

const describe = ({ productName, size, color }: StockItem) => `${productName} (${size}, ${color})`;

export const insufficientStock = (item: StockItem) =>
  new DomainError(
    'conflict',
    'insufficient_stock',
    `Há só ${item.stock} em estoque de ${describe(item)}.`,
  );

/** Diferença aplicada ao saldo num ajuste manual. Nunca deixa o estoque negativo. */
export function manualChange(kind: ManualMovementKind, quantity: number, item: StockItem): number {
  switch (kind) {
    case 'restock':
      return quantity;
    case 'count':
      return quantity - item.stock;
    case 'loss':
      if (quantity > item.stock) throw insufficientStock(item);
      return -quantity;
  }
}

/**
 * Movimento de uma integração. Venda na loja virtual de algo que acabou de sair no caixa não
 * pode ser recusada (o cliente já pagou), então o saldo para em zero e o excesso é registrado.
 */
export function externalChange(change: number, item: StockItem) {
  const applied = Math.max(change, -item.stock);
  return { applied, shortfall: applied - change };
}
