import type {
  OperatorDto,
  PaymentMethod,
  SaleDto,
  SaleInput,
  ScannedItemDto,
} from '@balcao/contracts';

export interface CartLine {
  item: ScannedItemDto;
  quantity: number;
}

export interface Cart {
  /** Identifica esta venda no servidor: reenviar depois de uma falha não duplica. */
  clientId: string;
  lines: CartLine[];
  discountCents: number;
}

export const emptyCart = (): Cart => ({
  clientId: crypto.randomUUID(),
  lines: [],
  discountCents: 0,
});

const STORAGE_KEY = 'balcao:carrinho';

/** O carrinho sobrevive a um recarregamento da página no meio do atendimento. */
export function loadCart(): Cart {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Cart | null;
    return saved?.clientId && Array.isArray(saved.lines) ? saved : emptyCart();
  } catch {
    return emptyCart();
  }
}
export const saveCart = (cart: Cart) => localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));

/** Bipar a mesma peça de novo soma uma unidade, sem passar do que há em estoque. */
export function addItem(cart: Cart, item: ScannedItemDto): { cart: Cart; limited: boolean } {
  const existing = cart.lines.find((line) => line.item.variant.id === item.variant.id);
  const current = existing?.quantity ?? 0;
  if (current + 1 > item.variant.stock) return { cart, limited: true };
  const lines = existing
    ? cart.lines.map((line) => (line === existing ? { item, quantity: current + 1 } : line))
    : [...cart.lines, { item, quantity: 1 }];
  return { cart: { ...cart, lines }, limited: false };
}

export function setQuantity(cart: Cart, variantId: string, quantity: number): Cart {
  const lines = cart.lines
    .map((line) => (line.item.variant.id === variantId ? { ...line, quantity } : line))
    .filter((line) => line.quantity > 0);
  return { ...cart, lines };
}

/** Comprovante provisório da venda guardada sem internet; o número sai quando ela for enviada. */
export function provisionalSale(
  cart: Cart,
  input: SaleInput,
  operator: Pick<OperatorDto, 'id' | 'name'>,
  soldAt: string,
): SaleDto {
  const sum = totals(cart);
  const method: PaymentMethod = input.method;
  const received = method === 'cash' ? (input.receivedCents ?? sum.totalCents) : null;
  return {
    id: cart.clientId,
    number: 0,
    status: 'completed',
    offline: true,
    items: cart.lines.map(({ item, quantity }) => ({
      variantId: item.variant.id,
      productId: item.product.id,
      productName: item.product.name,
      sku: item.variant.sku,
      barcode: item.variant.barcode,
      size: item.variant.size,
      color: item.variant.color,
      quantity,
      unitPriceCents: item.product.priceCents,
      missing: 0,
    })),
    subtotalCents: sum.subtotalCents,
    discountCents: sum.discountCents,
    totalCents: sum.totalCents,
    payment: {
      method,
      receivedCents: received,
      changeCents: received === null ? 0 : received - sum.totalCents,
    },
    operator: { id: operator.id, name: operator.name },
    customerCpf: input.customerCpf?.replace(/\D/g, '') || null,
    createdAt: soldAt,
    canceledAt: null,
    cancelReason: null,
    // Sem internet não há como falar com a Sefaz: a nota sai quando a venda for enviada.
    nfce: null,
  };
}

export function totals(cart: Cart) {
  const subtotalCents = cart.lines.reduce(
    (total, { item, quantity }) => total + item.product.priceCents * quantity,
    0,
  );
  const discountCents = Math.min(cart.discountCents, subtotalCents);
  return {
    subtotalCents,
    discountCents,
    totalCents: subtotalCents - discountCents,
    units: cart.lines.reduce((total, { quantity }) => total + quantity, 0),
  };
}
