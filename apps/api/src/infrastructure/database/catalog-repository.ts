import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { CatalogRepository } from '../../application/ports/repositories.ts';
import type { Product, Variant } from '../../domain/catalog.ts';
import { DomainError } from '../../domain/errors.ts';
import { isUniqueViolation, runInTransaction } from './connection.ts';
import { normalizeText, searchTerms } from './stock-rows.ts';

interface ProductRow {
  id: string;
  store_id: string;
  name: string;
  price_cents: number;
  active: number;
  taxes: string | null;
  created_at: string;
}
interface VariantRow {
  id: string;
  product_id: string;
  sku: string;
  barcode: string;
  size: string;
  color: string;
  stock: number;
}

const IN_JSON = 'IN (SELECT value FROM json_each(?))';

const toVariant = (row: VariantRow): Variant => ({
  id: row.id,
  sku: row.sku,
  barcode: row.barcode,
  size: row.size,
  color: row.color,
  stock: row.stock,
});

export function makeCatalogRepository(db: DatabaseSync): CatalogRepository {
  const all = <Row>(sql: string, ...params: SQLInputValue[]) =>
    db.prepare(sql).all(...params) as Row[];

  function hydrate(rows: ProductRow[]): Product[] {
    const variants = all<VariantRow>(
      `SELECT * FROM variants WHERE product_id ${IN_JSON} ORDER BY position`,
      JSON.stringify(rows.map(({ id }) => id)),
    );
    const byProduct = Map.groupBy(variants, ({ product_id }) => product_id);
    return rows.map((row) => ({
      id: row.id,
      storeId: row.store_id,
      name: row.name,
      priceCents: row.price_cents,
      active: row.active === 1,
      taxes: row.taxes ? JSON.parse(row.taxes) : null,
      createdAt: row.created_at,
      variants: (byProduct.get(row.id) ?? []).map(toVariant),
    }));
  }

  function findOne(storeId: string, id: string) {
    const row = db
      .prepare('SELECT * FROM products WHERE store_id = ? AND id = ?')
      .get(storeId, id) as ProductRow | undefined;
    return row ? (hydrate([row])[0] ?? null) : null;
  }

  function pairs(storeId: string, variantRows: VariantRow[]) {
    const products = hydrate(
      all<ProductRow>(
        `SELECT * FROM products WHERE store_id = ? AND id ${IN_JSON}`,
        storeId,
        JSON.stringify(variantRows.map(({ product_id }) => product_id)),
      ),
    );
    const byId = new Map(products.map((product) => [product.id, product]));
    return variantRows.flatMap((row) => {
      const product = byId.get(row.product_id);
      return product ? [{ product, variant: toVariant(row) }] : [];
    });
  }

  function write(product: Product) {
    const searchText = normalizeText(
      [product.name, ...product.variants.flatMap(({ sku, color }) => [sku, color])].join(' '),
    );
    db.prepare(
      `INSERT INTO products (id, store_id, name, search_text, price_cents, active, taxes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, search_text = excluded.search_text,
         price_cents = excluded.price_cents, active = excluded.active, taxes = excluded.taxes
       WHERE products.store_id = excluded.store_id`,
    ).run(
      product.id,
      product.storeId,
      product.name,
      searchText,
      product.priceCents,
      Number(product.active),
      product.taxes ? JSON.stringify(product.taxes) : null,
      product.createdAt,
    );
    db.prepare(
      `DELETE FROM variants WHERE store_id = ? AND product_id = ? AND id NOT ${IN_JSON}`,
    ).run(product.storeId, product.id, JSON.stringify(product.variants.map(({ id }) => id)));
    const upsert = db.prepare(
      `INSERT INTO variants (id, store_id, product_id, position, sku, barcode, size, color, stock)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET position = excluded.position, sku = excluded.sku,
         barcode = excluded.barcode, size = excluded.size, color = excluded.color
       WHERE variants.store_id = excluded.store_id`,
    );
    product.variants.forEach((variant, position) => {
      upsert.run(
        variant.id,
        product.storeId,
        product.id,
        position,
        variant.sku,
        variant.barcode,
        variant.size,
        variant.color,
        variant.stock,
      );
    });
  }

  return {
    async search({ storeId, search, page, pageSize }) {
      const terms = searchTerms(search);
      const where = ['store_id = ?', ...terms.map(() => 'instr(search_text, ?) > 0')].join(' AND ');
      const params = [storeId, ...terms];
      const rows = all<ProductRow>(
        `SELECT * FROM products WHERE ${where} ORDER BY name COLLATE NOCASE, id LIMIT ? OFFSET ?`,
        ...params,
        pageSize,
        (page - 1) * pageSize,
      );
      const { total } = db
        .prepare(`SELECT COUNT(*) AS total FROM products WHERE ${where}`)
        .get(...params) as { total: number };
      return { items: hydrate(rows), total };
    },
    async findById(storeId, id) {
      return findOne(storeId, id);
    },
    async findVariants(storeId, variantIds) {
      return pairs(
        storeId,
        all<VariantRow>(
          `SELECT * FROM variants WHERE store_id = ? AND id ${IN_JSON}`,
          storeId,
          JSON.stringify(variantIds),
        ),
      );
    },
    async findBySkus(storeId, skus) {
      // A comparação sai da coluna `sku`, que não diferencia maiúsculas.
      return pairs(
        storeId,
        all<VariantRow>(
          `SELECT * FROM variants WHERE store_id = ? AND sku ${IN_JSON}`,
          storeId,
          JSON.stringify(skus),
        ),
      );
    },
    async findByCode(storeId, code) {
      const rows = all<VariantRow>(
        `SELECT v.* FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.store_id = ? AND p.active = 1 AND (v.barcode = ? OR v.sku = ?)
         ORDER BY v.barcode = ? DESC LIMIT 1`,
        storeId,
        code,
        code,
        code,
      );
      return pairs(storeId, rows)[0] ?? null;
    },
    async save(product) {
      try {
        runInTransaction(db, () => write(product));
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        throw error.message.includes('variants.barcode')
          ? new DomainError(
              'conflict',
              'barcode_exists',
              'Um dos códigos de barras já pertence a outra peça.',
            )
          : new DomainError('conflict', 'sku_exists', 'Um dos SKUs já pertence a outra peça.');
      }
    },
    async delete(storeId, id) {
      return (
        db.prepare('DELETE FROM products WHERE store_id = ? AND id = ?').run(storeId, id).changes >
        0
      );
    },
    async reserveBarcodeSequence(storeId, count) {
      const { first } = db
        .prepare(
          'UPDATE stores SET next_barcode = next_barcode + ? WHERE id = ? RETURNING next_barcode - ? AS first',
        )
        .get(count, storeId, count) as { first: number };
      return Array.from({ length: count }, (_, index) => first + index);
    },
  };
}
