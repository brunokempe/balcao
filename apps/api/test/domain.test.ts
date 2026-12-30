import { describe, expect, it } from 'vitest';
import {
  assertValidBarcode,
  gtinCheckDigit,
  inStoreBarcode,
  isGtin,
} from '../src/domain/barcode.ts';
import { priceSale, type SaleItem } from '../src/domain/sale.ts';
import { externalChange } from '../src/domain/stock.ts';

describe('código de barras', () => {
  it('confere o dígito verificador de EAN-13, EAN-8 e UPC-A', () => {
    expect(isGtin('7891234567895')).toBe(true);
    expect(isGtin('7891234567890')).toBe(false);
    expect(isGtin('96385074')).toBe(true);
    expect(isGtin('036000291452')).toBe(true);
  });

  it('gera EAN-13 interno válido começando com 20', () => {
    const code = inStoreBarcode(42);
    expect(code).toBe(`200000000042${gtinCheckDigit('200000000042')}`);
    expect(isGtin(code)).toBe(true);
  });

  it('recusa EAN digitado errado e aceita código interno com letras', () => {
    expect(() => assertValidBarcode('7891234567890')).toThrow(/dígito verificador/);
    expect(() => assertValidBarcode('LEG-P.01')).not.toThrow();
    expect(() => assertValidBarcode('com espaço')).toThrow();
  });
});

const item = (quantity: number, unitPriceCents: number): SaleItem => ({
  variantId: 'v',
  productId: 'p',
  productName: 'Peça',
  sku: 'S',
  barcode: 'B',
  size: 'M',
  color: 'Preto',
  quantity,
  unitPriceCents,
  missing: 0,
});

describe('venda', () => {
  it('soma, aplica desconto e calcula o troco', () => {
    const totals = priceSale({
      items: [item(2, 5000), item(1, 3000)],
      discountCents: 1000,
      method: 'cash',
      receivedCents: 15000,
    });
    expect(totals).toMatchObject({ subtotalCents: 13000, totalCents: 12000 });
    expect(totals.payment.changeCents).toBe(3000);
  });

  it('recusa desconto maior que o total e dinheiro a menos', () => {
    expect(() =>
      priceSale({
        items: [item(1, 1000)],
        discountCents: 2000,
        method: 'pix',
        receivedCents: null,
      }),
    ).toThrow(/desconto/);
    expect(() =>
      priceSale({ items: [item(1, 1000)], discountCents: 0, method: 'cash', receivedCents: 500 }),
    ).toThrow(/menor que o total/);
  });
});

describe('movimento externo', () => {
  it('nunca deixa o saldo negativo e registra o que faltou', () => {
    const stockItem = {
      variantId: 'v',
      productId: 'p',
      productName: 'Peça',
      sku: 'S',
      barcode: 'B',
      size: 'M',
      color: 'Preto',
      stock: 1,
    };
    expect(externalChange(-3, stockItem)).toEqual({ applied: -1, shortfall: 2 });
    expect(externalChange(2, stockItem)).toEqual({ applied: 2, shortfall: 0 });
  });
});
