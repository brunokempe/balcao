import { DomainError, notFound } from '../../domain/errors.ts';
import type { Operator } from '../../domain/store.ts';
import type { Clock, PasswordHasher, TokenGenerator } from '../ports/gateways.ts';
import type { StoreRepository, UserRepository } from '../ports/repositories.ts';

/** Cobre um turno longo de caixa sem pedir a senha no meio do dia. */
export const SESSION_HOURS = 14;
export const MIN_PASSWORD_LENGTH = 10;

export interface SignUpCommand {
  storeName: string;
  ownerName: string;
  email: string;
  password: string;
}

export interface CashierCommand {
  name: string;
  email: string;
  password: string;
}

interface Dependencies {
  stores: StoreRepository;
  users: UserRepository;
  passwords: PasswordHasher;
  tokens: TokenGenerator;
  clock: Clock;
}

const unauthorized = (message: string) => new DomainError('unauthorized', 'unauthorized', message);

export function makeAccessService({ stores, users, passwords, tokens, clock }: Dependencies) {
  // Conferir contra um hash qualquer mantém o tempo de resposta igual quando o e-mail não existe.
  const decoyHash = passwords.hash(tokens.token());

  async function assertStrong(password: string) {
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new DomainError(
        'invalid',
        'weak_password',
        `A senha precisa de ao menos ${MIN_PASSWORD_LENGTH} caracteres.`,
      );
    }
  }

  async function openSession(userId: string): Promise<string> {
    const token = tokens.token();
    const expiresAt = new Date(clock().getTime() + SESSION_HOURS * 3_600_000).toISOString();
    await users.createSession({ tokenHash: tokens.hash(token), userId, expiresAt });
    return token;
  }

  return {
    /** Cria a loja com quem é dono dela e já deixa a pessoa conectada. */
    async signUp({ storeName, ownerName, email, password }: SignUpCommand): Promise<string> {
      await assertStrong(password);
      const storeId = tokens.id();
      const owner = {
        id: tokens.id(),
        storeId,
        name: ownerName,
        email: email.toLowerCase(),
        passwordHash: await passwords.hash(password),
        role: 'owner' as const,
      };
      await stores.createWithOwner(
        { id: storeId, name: storeName, createdAt: clock().toISOString() },
        owner,
      );
      return openSession(owner.id);
    },

    async signIn(email: string, password: string): Promise<string> {
      const user = await users.findByEmail(email.toLowerCase());
      const matches = await passwords.verify(password, user?.passwordHash ?? (await decoyHash));
      if (!user || !matches) throw unauthorized('E-mail ou senha incorretos.');
      return openSession(user.id);
    },

    async authenticate(token: string | undefined): Promise<Operator> {
      const operator = token ? await users.findOperator(tokens.hash(token), clock()) : null;
      if (!operator) throw unauthorized('Entre para continuar.');
      return operator;
    },

    signOut: (token: string) => users.deleteSession(tokens.hash(token)),

    listTeam: (storeId: string) => users.listByStore(storeId),

    /** Quem é dono cadastra a pessoa do caixa e entrega a senha inicial pessoalmente. */
    async addCashier(owner: Operator, { name, email, password }: CashierCommand) {
      assertOwner(owner);
      await assertStrong(password);
      const user = {
        id: tokens.id(),
        storeId: owner.storeId,
        name,
        email: email.toLowerCase(),
        passwordHash: await passwords.hash(password),
        role: 'cashier' as const,
      };
      await users.create(user);
      return user;
    },

    async removeCashier(owner: Operator, id: string) {
      assertOwner(owner);
      if (!(await users.deleteCashier(owner.storeId, id))) throw notFound('Pessoa da equipe');
    },
  };
}

export type AccessService = ReturnType<typeof makeAccessService>;

/** Ações de gestão (cadastro, chaves de integração) ficam com quem é dono da loja. */
export function assertOwner(operator: Operator): void {
  if (operator.role !== 'owner') {
    throw new DomainError('forbidden', 'forbidden', 'Só quem é dono da loja pode fazer isso.');
  }
}
