import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { StockRepository } from '../../application/ports/repositories.ts';
import { DomainError, notFound } from '../../domain/errors.ts';
import { runInTransaction } from './connection.ts';
import {
  applyMovement,
  readStockItem,
  searchTerms,
  STOCK_ITEM_SELECT,
  toMovement,
  toStockItem,
  type MovementRow,
  type StockItemRow,
} from './stock-rows.ts';

export function makeStockRepository(db: DatabaseSync): StockRepository {
  const count = (sql: string, ...params: SQLInputValue[]) =>
    (db.prepare(sql).get(...params) as { total: number }).total;

  return {
    async list({ storeId, search, lowOnly, lowStockThreshold, page, pageSize }) {
      const conditions = ['v.store_id = ?'];
      const params: SQLInputValue[] = [storeId];
      for (const term of searchTerms(search)) {
        conditions.push('(instr(p.search_text, ?) > 0 OR v.barcode = upper(?))');
        params.push(term, term);
      }
      if (lowOnly) {
        conditions.push('v.stock <= ?');
        params.push(lowStockThreshold);
      }
      const where = conditions.join(' AND ');
      const rows = db
        .prepare(
          `${STOCK_ITEM_SELECT} WHERE ${where}
           ORDER BY p.name COLLATE NOCASE, p.id, v.position LIMIT ? OFFSET ?`,
        )
        .all(...params, pageSize, (page - 1) * pageSize) as unknown as StockItemRow[];
      const total = count(
        `SELECT COUNT(*) AS total FROM variants v JOIN products p ON p.id = v.product_id WHERE ${where}`,
        ...params,
      );
      return { items: rows.map(toStockItem), total };
    },

    async apply(batch, change) {
      return runInTransaction(db, () =>
        batch.items.map(({ movementId, variantId, quantity }) => {
          const item = readStockItem(db, batch.storeId, variantId);
          if (!item) throw notFound('Variação');
          return applyMovement(db, item, {
            id: movementId,
            storeId: batch.storeId,
            kind: batch.kind,
            change: change(item, quantity),
            reference: batch.reference,
            author: batch.author,
            createdAt: batch.createdAt,
          });
        }),
      );
    },

    async applyExternal(movement, change) {
      return runInTransaction(db, () => {
        const seen = db
          .prepare(
            `SELECT m.*, e.shortfall FROM external_events e JOIN stock_movements m ON m.id = e.movement_id
             WHERE e.store_id = ? AND e.idempotency_key = ?`,
          )
          .get(movement.storeId, movement.idempotencyKey) as
          (MovementRow & { shortfall: number }) | undefined;
        if (seen) return { movement: toMovement(seen), shortfall: seen.shortfall, replayed: true };

        const row = db
          .prepare(`${STOCK_ITEM_SELECT} WHERE v.store_id = ? AND (v.barcode = ? OR v.sku = ?)`)
          .get(movement.storeId, movement.code, movement.code) as StockItemRow | undefined;
        if (!row) {
          throw new DomainError(
            'not_found',
            'unknown_code',
            `Nenhuma peça com o SKU ou código ${movement.code}.`,
          );
        }
        const { applied, shortfall } = change(toStockItem(row));
        const saved = applyMovement(db, toStockItem(row), {
          id: movement.movementId,
          storeId: movement.storeId,
          kind: 'external',
          change: applied,
          reference: movement.idempotencyKey,
          author: movement.author,
          createdAt: movement.createdAt,
        });
        db.prepare(
          'INSERT INTO external_events (store_id, idempotency_key, movement_id, shortfall) VALUES (?, ?, ?, ?)',
        ).run(movement.storeId, movement.idempotencyKey, saved.id, shortfall);
        return { movement: saved, shortfall, replayed: false };
      });
    },

    async listMovements({ storeId, variantId, kinds, page, pageSize }) {
      const conditions = ['store_id = ?'];
      const params: SQLInputValue[] = [storeId];
      if (variantId) {
        conditions.push('variant_id = ?');
        params.push(variantId);
      }
      if (kinds?.length) {
        conditions.push('kind IN (SELECT value FROM json_each(?))');
        params.push(JSON.stringify(kinds));
      }
      const where = conditions.join(' AND ');
      const rows = db
        .prepare(
          `SELECT * FROM stock_movements WHERE ${where}
           ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`,
        )
        .all(...params, pageSize, (page - 1) * pageSize) as unknown as MovementRow[];
      return {
        items: rows.map(toMovement),
        total: count(`SELECT COUNT(*) AS total FROM stock_movements WHERE ${where}`, ...params),
      };
    },
  };
}
