import { DomainError, notFound } from '../../domain/errors.ts';
import { isValidCpf } from '../../domain/fiscal/document.ts';
import { cancelSale, priceSale, type PaymentMethod, type Sale } from '../../domain/sale.ts';
import type { Operator } from '../../domain/store.ts';
import type { Clock, TokenGenerator } from '../ports/gateways.ts';
import type { CatalogRepository, PageRequest, SaleRepository } from '../ports/repositories.ts';

export interface SaleCommand {
  clientId: string;
  items: { variantId: string; quantity: number }[];
  discountCents: number;
  method: PaymentMethod;
  receivedCents: number | null;
  customerCpf?: string | null | undefined;
  /** Presente quando a venda foi feita sem internet e está sendo enviada agora. */
  offline?: { soldAt: string } | undefined;
}

/** Venda guardada no caixa por mais tempo que isso já não entra sozinha: precisa de conferência. */
const OFFLINE_LIMIT_MS = 7 * 24 * 3_600_000;

interface Dependencies {
  sales: SaleRepository;
  catalog: CatalogRepository;
  tokens: TokenGenerator;
  clock: Clock;
}

export function makeSalesService({ sales, catalog, tokens, clock }: Dependencies) {
  async function getById(storeId: string, id: string): Promise<Sale> {
    const sale = await sales.findById(storeId, id);
    if (!sale) throw notFound('Venda');
    return sale;
  }

  function customerCpf(raw: string | null | undefined): string | null {
    const cpf = raw?.replace(/\D/g, '') ?? '';
    if (!cpf) return null;
    if (!isValidCpf(cpf)) throw new DomainError('invalid', 'invalid_cpf', 'Confira o CPF da nota.');
    return cpf;
  }

  /** Hora da venda: a do caixa quando veio sem internet, desde que não seja futura nem antiga. */
  function saleTime(soldAt: string | undefined): string {
    const now = clock();
    if (!soldAt) return now.toISOString();
    const when = new Date(soldAt);
    if (when.getTime() > now.getTime()) return now.toISOString();
    if (now.getTime() - when.getTime() > OFFLINE_LIMIT_MS) {
      throw new DomainError(
        'invalid',
        'offline_too_old',
        'Esta venda ficou guardada no caixa por mais de 7 dias. Registre de novo, conferindo o estoque.',
      );
    }
    return when.toISOString();
  }

  /** Venda que veio sem internet aceita peça pausada depois: ela já foi entregue. */
  async function buildItems(storeId: string, lines: SaleCommand['items'], offline: boolean) {
    const found = await catalog.findVariants(
      storeId,
      lines.map(({ variantId }) => variantId),
    );
    const byId = new Map(found.map((entry) => [entry.variant.id, entry]));
    return lines.map(({ variantId, quantity }) => {
      const entry = byId.get(variantId);
      if (!entry || (!entry.product.active && !offline)) throw notFound('Peça da venda');
      const { product, variant } = entry;
      return {
        variantId,
        productId: product.id,
        productName: product.name,
        sku: variant.sku,
        barcode: variant.barcode,
        size: variant.size,
        color: variant.color,
        quantity,
        unitPriceCents: product.priceCents,
        missing: 0,
      };
    });
  }

  return {
    getById,

    /** Repetir o mesmo `clientId` (internet caiu, clique duplo) devolve a venda já feita. */
    async register(operator: Operator, command: SaleCommand): Promise<Sale> {
      const existing = await sales.findByClientId(operator.storeId, command.clientId);
      if (existing) return existing;
      const items = await buildItems(
        operator.storeId,
        command.items,
        command.offline !== undefined,
      );
      const createdAt = saleTime(command.offline?.soldAt);
      const totals = priceSale({
        items,
        discountCents: command.discountCents,
        method: command.method,
        receivedCents: command.receivedCents,
      });
      try {
        return await sales.place(
          {
            id: tokens.id(),
            storeId: operator.storeId,
            clientId: command.clientId,
            status: 'completed',
            offline: command.offline !== undefined,
            items,
            ...totals,
            operator: { id: operator.id, name: operator.name },
            customerCpf: customerCpf(command.customerCpf),
            createdAt,
            canceledAt: null,
            cancelReason: null,
          },
          items.map(() => tokens.id()),
          { allowShortfall: command.offline !== undefined },
        );
      } catch (error) {
        // Dois envios simultâneos da mesma venda: o segundo encontra a gravada pelo primeiro.
        if (error instanceof DomainError && error.code === 'duplicate_sale') {
          const placed = await sales.findByClientId(operator.storeId, command.clientId);
          if (placed) return placed;
        }
        throw error;
      }
    },

    /** Cancela e devolve as peças ao estoque. */
    async cancel(operator: Operator, id: string, reason: string): Promise<Sale> {
      const sale = await getById(operator.storeId, id);
      const canceled = cancelSale(sale, reason || `Cancelada por ${operator.name}`, clock());
      const saved = await sales.cancel(
        canceled,
        sale.items.map(() => tokens.id()),
      );
      if (!saved) {
        throw new DomainError('conflict', 'already_canceled', 'Esta venda já foi cancelada.');
      }
      return canceled;
    },

    list: (storeId: string, range: { from: string; to: string } & PageRequest) =>
      sales.list({ storeId, ...range }),
    summary: (storeId: string, range: { from: string; to: string }) =>
      sales.summary({ storeId, ...range }),
  };
}

export type SalesService = ReturnType<typeof makeSalesService>;
