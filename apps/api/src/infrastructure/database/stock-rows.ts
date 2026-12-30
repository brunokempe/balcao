import type { DatabaseSync } from 'node:sqlite';
import type { StockItem, StockMovement, StockMovementKind } from '../../domain/stock.ts';

/** Leitura e gravação de saldos compartilhadas por vendas, ajustes e integrações. */

export interface StockItemRow {
  variant_id: string;
  product_id: string;
  product_name: string;
  sku: string;
  barcode: string;
  size: string;
  color: string;
  stock: number;
}

export interface MovementRow {
  id: string;
  store_id: string;
  variant_id: string;
  product_name: string;
  sku: string;
  size: string;
  color: string;
  kind: string;
  change: number;
  stock_after: number;
  reference: string;
  author: string;
  created_at: string;
}

export const STOCK_ITEM_SELECT = `SELECT v.id AS variant_id, p.id AS product_id, p.name AS product_name,
  v.sku, v.barcode, v.size, v.color, v.stock
  FROM variants v JOIN products p ON p.id = v.product_id`;

export const toStockItem = (row: StockItemRow): StockItem => ({
  variantId: row.variant_id,
  productId: row.product_id,
  productName: row.product_name,
  sku: row.sku,
  barcode: row.barcode,
  size: row.size,
  color: row.color,
  stock: row.stock,
});

export const toMovement = (row: MovementRow): StockMovement => ({
  id: row.id,
  storeId: row.store_id,
  variantId: row.variant_id,
  productName: row.product_name,
  sku: row.sku,
  size: row.size,
  color: row.color,
  kind: row.kind as StockMovementKind,
  change: row.change,
  stockAfter: row.stock_after,
  reference: row.reference,
  author: row.author,
  createdAt: row.created_at,
});

export function readStockItem(db: DatabaseSync, storeId: string, variantId: string) {
  const row = db
    .prepare(`${STOCK_ITEM_SELECT} WHERE v.store_id = ? AND v.id = ?`)
    .get(storeId, variantId) as StockItemRow | undefined;
  return row ? toStockItem(row) : null;
}

/** Só chame dentro de uma transação: grava o novo saldo e o histórico juntos. */
export function applyMovement(
  db: DatabaseSync,
  item: StockItem,
  movement: Pick<
    StockMovement,
    'id' | 'storeId' | 'kind' | 'change' | 'reference' | 'author' | 'createdAt'
  >,
): StockMovement {
  const full: StockMovement = {
    ...movement,
    variantId: item.variantId,
    productName: item.productName,
    sku: item.sku,
    size: item.size,
    color: item.color,
    stockAfter: item.stock + movement.change,
  };
  db.prepare('UPDATE variants SET stock = ? WHERE store_id = ? AND id = ?').run(
    full.stockAfter,
    full.storeId,
    full.variantId,
  );
  db.prepare(
    `INSERT INTO stock_movements (id, store_id, variant_id, product_name, sku, size, color, kind,
       change, stock_after, reference, author, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    full.id,
    full.storeId,
    full.variantId,
    full.productName,
    full.sku,
    full.size,
    full.color,
    full.kind,
    full.change,
    full.stockAfter,
    full.reference,
    full.author,
    full.createdAt,
  );
  return full;
}

/** Busca sem diferença entre maiúsculas, minúsculas e acentos. */
export const normalizeText = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export const searchTerms = (search: string | undefined) =>
  normalizeText(search ?? '')
    .split(/\s+/)
    .filter(Boolean);
