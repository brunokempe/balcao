import type { DatabaseSync } from 'node:sqlite';
import type { SaleRepository } from '../../application/ports/repositories.ts';
import { DomainError, notFound } from '../../domain/errors.ts';
import type { PaymentMethod, Sale } from '../../domain/sale.ts';
import { insufficientStock } from '../../domain/stock.ts';
import { isUniqueViolation, runInTransaction } from './connection.ts';
import { applyMovement, readStockItem } from './stock-rows.ts';

const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'pix', 'debit', 'credit'];

const saleReference = (sale: Pick<Sale, 'number'>) => `Venda ${sale.number}`;

export function makeSaleRepository(db: DatabaseSync): SaleRepository {
  const parse = (row: { snapshot: string } | undefined) =>
    row ? (JSON.parse(row.snapshot) as Sale) : null;

  /** Baixa as peças e devolve quanto faltou de cada uma (só com `allowShortfall`). */
  function takeItems(sale: Sale, movementIds: string[], allowShortfall: boolean): number[] {
    return sale.items.map((item, index) => {
      const current = readStockItem(db, sale.storeId, item.variantId);
      if (!current) throw notFound('Peça da venda');
      if (current.stock < item.quantity && !allowShortfall) throw insufficientStock(current);
      const taken = Math.min(item.quantity, current.stock);
      applyMovement(db, current, {
        id: movementIds[index] ?? '',
        storeId: sale.storeId,
        kind: 'sale',
        change: -taken,
        reference:
          saleReference(sale) + (taken < item.quantity ? ' (sem internet, faltou peça)' : ''),
        author: sale.operator.name,
        createdAt: sale.createdAt,
      });
      return item.quantity - taken;
    });
  }

  /** O cancelamento devolve só o que de fato saiu do estoque. */
  function returnItems(sale: Sale, movementIds: string[], createdAt: string) {
    sale.items.forEach((item, index) => {
      const current = readStockItem(db, sale.storeId, item.variantId);
      // Vendas gravadas antes do campo `missing` existir não têm o valor: nada faltou nelas.
      const returned = item.quantity - (item.missing ?? 0);
      if (!current || returned === 0) return;
      applyMovement(db, current, {
        id: movementIds[index] ?? '',
        storeId: sale.storeId,
        kind: 'sale_canceled',
        change: returned,
        reference: saleReference(sale),
        author: sale.operator.name,
        createdAt,
      });
    });
  }

  return {
    async place(draft, movementIds, { allowShortfall }) {
      try {
        return runInTransaction(db, () => {
          const { number } = db
            .prepare(
              'UPDATE stores SET next_sale_number = next_sale_number + 1 WHERE id = ? RETURNING next_sale_number - 1 AS number',
            )
            .get(draft.storeId) as { number: number };
          const numbered: Sale = { ...draft, number };
          const missing = takeItems(numbered, movementIds, allowShortfall);
          const sale: Sale = {
            ...numbered,
            items: numbered.items.map((item, index) => ({ ...item, missing: missing[index] ?? 0 })),
          };
          db.prepare(
            `INSERT INTO sales (id, store_id, number, client_id, status, method, total_cents,
               items_count, created_at, snapshot)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            sale.id,
            sale.storeId,
            sale.number,
            sale.clientId,
            sale.status,
            sale.payment.method,
            sale.totalCents,
            sale.items.reduce((total, { quantity }) => total + quantity, 0),
            sale.createdAt,
            JSON.stringify(sale),
          );
          return sale;
        });
      } catch (error) {
        if (isUniqueViolation(error) && error.message.includes('client_id')) {
          throw new DomainError('conflict', 'duplicate_sale', 'Esta venda já foi registrada.');
        }
        throw error;
      }
    },

    async findById(storeId, id) {
      return parse(
        db.prepare('SELECT snapshot FROM sales WHERE store_id = ? AND id = ?').get(storeId, id) as
          { snapshot: string } | undefined,
      );
    },

    async findByClientId(storeId, clientId) {
      return parse(
        db
          .prepare('SELECT snapshot FROM sales WHERE store_id = ? AND client_id = ?')
          .get(storeId, clientId) as { snapshot: string } | undefined,
      );
    },

    async cancel(sale, movementIds) {
      return runInTransaction(db, () => {
        const updated = db
          .prepare(
            `UPDATE sales SET status = 'canceled', snapshot = ?
             WHERE store_id = ? AND id = ? AND status = 'completed'`,
          )
          .run(JSON.stringify(sale), sale.storeId, sale.id).changes;
        if (updated === 0) return false;
        returnItems(sale, movementIds, sale.canceledAt ?? sale.createdAt);
        return true;
      });
    },

    async list({ storeId, from, to, page, pageSize }) {
      const rows = db
        .prepare(
          `SELECT snapshot FROM sales WHERE store_id = ? AND created_at >= ? AND created_at < ?
           ORDER BY number DESC LIMIT ? OFFSET ?`,
        )
        .all(storeId, from, to, pageSize, (page - 1) * pageSize) as { snapshot: string }[];
      const { total } = db
        .prepare(
          'SELECT COUNT(*) AS total FROM sales WHERE store_id = ? AND created_at >= ? AND created_at < ?',
        )
        .get(storeId, from, to) as { total: number };
      return { items: rows.map((row) => JSON.parse(row.snapshot) as Sale), total };
    },

    async summary({ storeId, from, to }) {
      const rows = db
        .prepare(
          `SELECT status, method, COUNT(*) AS count, SUM(total_cents) AS total, SUM(items_count) AS items
           FROM sales WHERE store_id = ? AND created_at >= ? AND created_at < ?
           GROUP BY status, method`,
        )
        .all(storeId, from, to) as {
        status: string;
        method: PaymentMethod;
        count: number;
        total: number;
        items: number;
      }[];
      const completed = rows.filter(({ status }) => status === 'completed');
      const byMethod = Object.fromEntries(PAYMENT_METHODS.map((method) => [method, 0])) as Record<
        PaymentMethod,
        number
      >;
      for (const { method, total } of completed) byMethod[method] += total;
      return {
        salesCount: completed.reduce((sum, { count }) => sum + count, 0),
        canceledCount: rows
          .filter(({ status }) => status === 'canceled')
          .reduce((sum, { count }) => sum + count, 0),
        totalCents: completed.reduce((sum, { total }) => sum + total, 0),
        itemsCount: completed.reduce((sum, { items }) => sum + items, 0),
        byMethod,
      };
    },
  };
}
