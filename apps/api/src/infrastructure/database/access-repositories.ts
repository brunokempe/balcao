import type { DatabaseSync } from 'node:sqlite';
import type { StoreRepository, UserRepository } from '../../application/ports/repositories.ts';
import { DomainError } from '../../domain/errors.ts';
import type { Operator, Role, User } from '../../domain/store.ts';
import { isUniqueViolation, runInTransaction } from './connection.ts';

interface UserRow {
  id: string;
  store_id: string;
  name: string;
  email: string;
  password_hash: string;
  role: Role;
}

const toUser = (row: UserRow): User => ({
  id: row.id,
  storeId: row.store_id,
  name: row.name,
  email: row.email,
  passwordHash: row.password_hash,
  role: row.role,
});

const emailTaken = () =>
  new DomainError('conflict', 'email_exists', 'Já existe uma conta com esse e-mail.');

export function makeStoreRepository(db: DatabaseSync): StoreRepository {
  return {
    async createWithOwner(store, owner) {
      try {
        runInTransaction(db, () => {
          db.prepare('INSERT INTO stores (id, name, created_at) VALUES (?, ?, ?)').run(
            store.id,
            store.name,
            store.createdAt,
          );
          db.prepare(
            'INSERT INTO users (id, store_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
          ).run(owner.id, store.id, owner.name, owner.email, owner.passwordHash, owner.role);
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        throw emailTaken();
      }
    },
  };
}

export function makeUserRepository(db: DatabaseSync): UserRepository {
  return {
    async findByEmail(email) {
      const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
        UserRow | undefined;
      return row ? toUser(row) : null;
    },
    async createSession({ tokenHash, userId, expiresAt }) {
      db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
        tokenHash,
        userId,
        expiresAt,
      );
    },
    async findOperator(tokenHash, now) {
      const row = db
        .prepare(
          `SELECT u.id, u.store_id AS storeId, s.name AS storeName, u.name, u.email, u.role
           FROM sessions x JOIN users u ON u.id = x.user_id JOIN stores s ON s.id = u.store_id
           WHERE x.token_hash = ? AND x.expires_at > ?`,
        )
        .get(tokenHash, now.toISOString());
      return (row as Operator | undefined) ?? null;
    },
    async deleteSession(tokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    },
    async listByStore(storeId) {
      const rows = db
        .prepare("SELECT * FROM users WHERE store_id = ? ORDER BY role = 'owner' DESC, name")
        .all(storeId) as unknown as UserRow[];
      return rows.map(toUser);
    },
    async create(user) {
      try {
        db.prepare(
          'INSERT INTO users (id, store_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(user.id, user.storeId, user.name, user.email, user.passwordHash, user.role);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        throw emailTaken();
      }
    },
    async deleteCashier(storeId, id) {
      // As sessões caem junto, pela chave estrangeira com ON DELETE CASCADE.
      return (
        db
          .prepare("DELETE FROM users WHERE store_id = ? AND id = ? AND role = 'cashier'")
          .run(storeId, id).changes > 0
      );
    },
  };
}
