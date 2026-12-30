import { DomainError, notFound } from '../../domain/errors.ts';
import type { Clock, TokenGenerator } from '../ports/gateways.ts';
import type { IntegrationKeyRepository } from '../ports/repositories.ts';

/** O prefixo identifica de onde veio a chave quando ela aparece num log ou num arquivo. */
const KEY_PREFIX = 'bal_';
const VISIBLE_CHARS = 8;

interface Dependencies {
  keys: IntegrationKeyRepository;
  tokens: TokenGenerator;
  clock: Clock;
}

/** Chaves que a loja entrega para outro sistema (loja virtual, ERP) ler e mexer no estoque. */
export function makeIntegrationService({ keys, tokens, clock }: Dependencies) {
  return {
    list: (storeId: string) => keys.list(storeId),

    /** A chave completa só existe nesta resposta; o banco guarda apenas o hash. */
    async create(storeId: string, name: string) {
      const secret = `${KEY_PREFIX}${tokens.token()}`;
      const key = {
        id: tokens.id(),
        storeId,
        name,
        prefix: secret.slice(0, KEY_PREFIX.length + VISIBLE_CHARS),
        createdAt: clock().toISOString(),
        lastUsedAt: null,
      };
      await keys.create(key, tokens.hash(secret));
      return { key, secret };
    },

    async revoke(storeId: string, id: string) {
      if (!(await keys.revoke(storeId, id))) throw notFound('Chave');
    },

    async authenticate(authorization: string | undefined) {
      const secret = authorization?.match(/^Bearer (\S+)$/)?.[1];
      const found = secret?.startsWith(KEY_PREFIX)
        ? await keys.use(tokens.hash(secret), clock())
        : null;
      if (!found) {
        throw new DomainError('unauthorized', 'invalid_key', 'Chave de integração inválida.');
      }
      return found;
    },
  };
}

export type IntegrationService = ReturnType<typeof makeIntegrationService>;
