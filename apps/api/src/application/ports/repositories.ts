import type { Product, Variant } from '../../domain/catalog.ts';
import type { FiscalSecrets, FiscalSettings, NfceDocument } from '../../domain/fiscal/document.ts';
import type { Environment } from '../../domain/fiscal/nfce.ts';
import type { PaymentMethod, Sale } from '../../domain/sale.ts';
import type {
  ManualMovementKind,
  StockItem,
  StockMovement,
  StockMovementKind,
} from '../../domain/stock.ts';
import type { IntegrationKey, Operator, Store, User } from '../../domain/store.ts';

/*
 * Todo método recebe `storeId`: é o repositório que garante que uma loja nunca lê nem altera
 * os dados de outra, mesmo que alguém envie o id de um registro alheio.
 */

export interface StoreRepository {
  /** Cria a loja e quem é dono dela juntos. Lança conflito se o e-mail já tiver conta. */
  createWithOwner(store: Store, owner: User): Promise<void>;
}

export interface UserRepository {
  findByEmail(email: string): Promise<User | null>;
  createSession(session: { tokenHash: string; userId: string; expiresAt: string }): Promise<void>;
  findOperator(tokenHash: string, now: Date): Promise<Operator | null>;
  deleteSession(tokenHash: string): Promise<void>;
  listByStore(storeId: string): Promise<User[]>;
  /** Lança conflito se o e-mail já tiver conta em qualquer loja. */
  create(user: User): Promise<void>;
  /** Apaga a pessoa e encerra os acessos dela; nunca apaga quem é dono. */
  deleteCashier(storeId: string, id: string): Promise<boolean>;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface PageRequest {
  page: number;
  pageSize: number;
}

export interface CatalogRepository {
  search(
    filter: { storeId: string; search?: string | undefined } & PageRequest,
  ): Promise<Page<Product>>;
  findById(storeId: string, id: string): Promise<Product | null>;
  findVariants(
    storeId: string,
    variantIds: string[],
  ): Promise<{ product: Product; variant: Variant }[]>;
  /** Inclui peças inativas. */
  findBySkus(storeId: string, skus: string[]): Promise<{ product: Product; variant: Variant }[]>;
  /** Procura pelo código de barras e, se não achar, pelo SKU. Só peças ativas. */
  findByCode(storeId: string, code: string): Promise<{ product: Product; variant: Variant } | null>;
  /**
   * Lança conflito se um SKU ou código de barras já for de outra peça da loja. O estoque só é
   * gravado em variações novas; depois disso ele muda por vendas e ajustes, que ficam no histórico.
   */
  save(product: Product): Promise<void>;
  delete(storeId: string, id: string): Promise<boolean>;
  /** Reserva números seguidos para gerar códigos internos; nunca devolve o mesmo duas vezes. */
  reserveBarcodeSequence(storeId: string, count: number): Promise<number[]>;
}

export interface SaleFilter extends PageRequest {
  storeId: string;
  from: string;
  to: string;
}

export interface SaleSummary {
  salesCount: number;
  canceledCount: number;
  totalCents: number;
  itemsCount: number;
  byMethod: Record<PaymentMethod, number>;
}

export interface SaleRepository {
  /**
   * Numera a venda, grava e baixa o estoque em uma única transação. Lança conflito se faltar
   * alguma peça; nesse caso nada é gravado. Com `allowShortfall` (venda feita sem internet), o
   * saldo para em zero e o que faltou fica em `missing`.
   */
  place(
    sale: Omit<Sale, 'number'>,
    movementIds: string[],
    options: { allowShortfall: boolean },
  ): Promise<Sale>;
  findById(storeId: string, id: string): Promise<Sale | null>;
  findByClientId(storeId: string, clientId: string): Promise<Sale | null>;
  /** Salva o cancelamento e devolve as peças, só se a venda ainda estiver concluída. */
  cancel(sale: Sale, movementIds: string[]): Promise<boolean>;
  list(filter: SaleFilter): Promise<Page<Sale>>;
  summary(filter: Omit<SaleFilter, keyof PageRequest>): Promise<SaleSummary>;
}

export interface StockBatch {
  storeId: string;
  kind: ManualMovementKind;
  reference: string;
  author: string;
  createdAt: string;
  items: { movementId: string; variantId: string; quantity: number }[];
}

export interface ExternalMovement {
  storeId: string;
  /** Chave única do evento na outra ponta: reenviar o mesmo evento não muda o saldo de novo. */
  idempotencyKey: string;
  code: string;
  change: number;
  author: string;
  movementId: string;
  createdAt: string;
}

export interface StockRepository {
  list(
    filter: {
      storeId: string;
      search?: string | undefined;
      lowOnly?: boolean | undefined;
      lowStockThreshold: number;
    } & PageRequest,
  ): Promise<Page<StockItem>>;
  /** Lê os saldos, aplica `change` e registra tudo numa transação; uma linha falhou, nada muda. */
  apply(
    batch: StockBatch,
    change: (item: StockItem, quantity: number) => number,
  ): Promise<StockMovement[]>;
  /** Devolve o resultado guardado quando a chave já foi usada. */
  applyExternal(
    movement: ExternalMovement,
    change: (item: StockItem) => { applied: number; shortfall: number },
  ): Promise<{ movement: StockMovement; shortfall: number; replayed: boolean }>;
  listMovements(
    filter: {
      storeId: string;
      variantId?: string | undefined;
      kinds?: StockMovementKind[];
    } & PageRequest,
  ): Promise<Page<StockMovement>>;
}

export interface IntegrationKeyRepository {
  create(key: IntegrationKey, tokenHash: string): Promise<void>;
  list(storeId: string): Promise<IntegrationKey[]>;
  revoke(storeId: string, id: string): Promise<boolean>;
  /** Registra o uso e devolve a loja dona da chave. */
  use(tokenHash: string, now: Date): Promise<{ storeId: string; name: string } | null>;
}

export interface FiscalRepository {
  getSettings(storeId: string): Promise<FiscalSettings | null>;
  /** Segredos abertos; só para assinar e falar com a Sefaz. */
  getSecrets(storeId: string): Promise<FiscalSecrets | null>;
  /** `secrets` indefinido mantém os que já estavam guardados. */
  saveSettings(settings: FiscalSettings, secrets: FiscalSecrets | undefined): Promise<void>;
  /** Reserva o próximo número da série; nunca devolve o mesmo duas vezes. */
  nextNumber(storeId: string, environment: Environment, series: number): Promise<number>;
  findBySale(storeId: string, saleId: string): Promise<NfceDocument | null>;
  listBySales(storeId: string, saleIds: string[]): Promise<NfceDocument[]>;
  save(document: NfceDocument): Promise<void>;
  /** Notas em contingência de todas as lojas, as mais antigas primeiro. */
  pendingContingency(limit: number): Promise<NfceDocument[]>;
}
