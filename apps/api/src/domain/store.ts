export type Role = 'owner' | 'cashier';

/** Cada loja é um cliente do Balcão; nenhum dado de uma loja aparece para outra. */
export interface Store {
  id: string;
  name: string;
  createdAt: string;
}

export interface User {
  id: string;
  storeId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
}

/** Quem está usando o caixa agora, já sem dados sensíveis. */
export interface Operator {
  id: string;
  storeId: string;
  storeName: string;
  name: string;
  email: string;
  role: Role;
}

export interface IntegrationKey {
  id: string;
  storeId: string;
  name: string;
  /** Começo da chave, para a pessoa reconhecer qual é sem que ela fique guardada. */
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}
