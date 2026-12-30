import { DomainError } from './errors.ts';

export type PaymentMethod = 'cash' | 'pix' | 'debit' | 'credit';
export type SaleStatus = 'completed' | 'canceled';

/** Retrato da peça no momento da venda: mudar o cadastro depois não altera vendas antigas. */
export interface SaleItem {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  barcode: string;
  size: string;
  color: string;
  quantity: number;
  unitPriceCents: number;
  /**
   * Unidades que já não estavam no estoque quando a venda chegou. Só acontece com venda feita
   * sem internet: a peça já tinha sido entregue, então a venda vale e a falta fica registrada.
   */
  missing: number;
}

export interface Sale {
  id: string;
  storeId: string;
  /** Sequência por loja, para a pessoa do caixa falar "venda 128". */
  number: number;
  /** Gerado pelo caixa antes de enviar: repetir o envio não cria outra venda. */
  clientId: string;
  status: SaleStatus;
  /** Feita sem internet e enviada depois; `createdAt` é a hora em que aconteceu no caixa. */
  offline: boolean;
  items: SaleItem[];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  payment: { method: PaymentMethod; receivedCents: number | null; changeCents: number };
  operator: { id: string; name: string };
  /** CPF na nota, quando a pessoa pede. */
  customerCpf: string | null;
  createdAt: string;
  canceledAt: string | null;
  cancelReason: string | null;
}

export interface SaleDraft {
  items: SaleItem[];
  discountCents: number;
  method: PaymentMethod;
  /** Só no dinheiro: quanto a pessoa entregou, para calcular o troco. */
  receivedCents: number | null;
}

const invalid = (code: string, message: string) => new DomainError('invalid', code, message);

/** Confere a venda e calcula os totais. As quantidades contra o estoque ficam com o repositório. */
export function priceSale(draft: SaleDraft) {
  if (draft.items.length === 0) throw invalid('empty_sale', 'Passe ao menos uma peça.');
  const subtotalCents = draft.items.reduce(
    (total, { quantity, unitPriceCents }) => total + quantity * unitPriceCents,
    0,
  );
  if (draft.discountCents > subtotalCents) {
    throw invalid('discount_too_high', 'O desconto não pode ser maior que o valor das peças.');
  }
  const totalCents = subtotalCents - draft.discountCents;
  if (draft.method !== 'cash') {
    return {
      subtotalCents,
      discountCents: draft.discountCents,
      totalCents,
      payment: { method: draft.method, receivedCents: null, changeCents: 0 },
    };
  }
  const receivedCents = draft.receivedCents ?? totalCents;
  if (receivedCents < totalCents) {
    throw invalid('not_enough_cash', 'O valor recebido é menor que o total da venda.');
  }
  return {
    subtotalCents,
    discountCents: draft.discountCents,
    totalCents,
    payment: { method: draft.method, receivedCents, changeCents: receivedCents - totalCents },
  };
}

export function cancelSale(sale: Sale, reason: string, now: Date): Sale {
  if (sale.status === 'canceled') {
    throw new DomainError('conflict', 'already_canceled', 'Esta venda já foi cancelada.');
  }
  return { ...sale, status: 'canceled', canceledAt: now.toISOString(), cancelReason: reason };
}
