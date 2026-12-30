import type { DatabaseSync } from 'node:sqlite';
import type { IntegrationKeyRepository } from '../../application/ports/repositories.ts';
import type { IntegrationKey } from '../../domain/store.ts';

interface KeyRow {
  id: string;
  store_id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

const toKey = (row: KeyRow): IntegrationKey => ({
  id: row.id,
  storeId: row.store_id,
  name: row.name,
  prefix: row.prefix,
  createdAt: row.created_at,
  lastUsedAt: row.last_used_at,
});

export function makeIntegrationKeyRepository(db: DatabaseSync): IntegrationKeyRepository {
  return {
    async create(key, tokenHash) {
      db.prepare(
        'INSERT INTO integration_keys (id, store_id, name, prefix, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(key.id, key.storeId, key.name, key.prefix, tokenHash, key.createdAt);
    },
    async list(storeId) {
      const rows = db
        .prepare('SELECT * FROM integration_keys WHERE store_id = ? ORDER BY created_at DESC')
        .all(storeId) as unknown as KeyRow[];
      return rows.map(toKey);
    },
    async revoke(storeId, id) {
      return (
        db.prepare('DELETE FROM integration_keys WHERE store_id = ? AND id = ?').run(storeId, id)
          .changes > 0
      );
    },
    async use(tokenHash, now) {
      const row = db
        .prepare(
          'UPDATE integration_keys SET last_used_at = ? WHERE token_hash = ? RETURNING store_id AS storeId, name',
        )
        .get(now.toISOString(), tokenHash);
      return (row as { storeId: string; name: string } | undefined) ?? null;
    },
  };
}
