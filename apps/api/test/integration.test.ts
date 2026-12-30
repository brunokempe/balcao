import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { legging, startApi, type Api, type StoreClient } from './support.ts';

let api: Api;
let store: StoreClient;
let secret: string;
beforeEach(async () => {
  api = await startApi();
  store = await api.openStore('dona@lojaum.test');
  await store.call('POST', '/products', legging());
  const created = await store.call('POST', '/integration-keys', { name: 'Loja virtual' });
  expect(created.statusCode).toBe(201);
  secret = created.json().secret;
});
afterEach(() => api.close());

const external = (url: string, payload?: object, key = secret) =>
  api.app.inject({
    method: payload ? 'POST' : 'GET',
    url: `/api/integration/v1${url}`,
    headers: { authorization: `Bearer ${key}` },
    ...(payload && { payload }),
  });

describe('API de integração', () => {
  it('recusa chave errada e não mostra a chave depois de criada', async () => {
    expect((await external('/stock', undefined, 'bal_errada')).statusCode).toBe(401);
    const keys = (await store.call('GET', '/integration-keys')).json();
    expect(keys[0]).toMatchObject({ name: 'Loja virtual' });
    expect(JSON.stringify(keys)).not.toContain(secret);
    expect(secret.startsWith(keys[0].prefix)).toBe(true);
  });

  it('lista o estoque e aplica a venda da loja virtual uma vez só', async () => {
    const stock = (await external('/stock')).json();
    expect(stock.items).toContainEqual(expect.objectContaining({ sku: 'LEG-P', stock: 3 }));

    const event = { idempotencyKey: 'pedido-1-item-1', code: 'LEG-P', change: -2 };
    const first = await external('/movements', event);
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ stock: 1, shortfall: 0, replayed: false });
    const again = await external('/movements', event);
    expect(again.json()).toMatchObject({ stock: 1, replayed: true });

    const history = (await store.call('GET', '/stock/movements')).json();
    expect(history.items[0]).toMatchObject({ kind: 'external', author: 'Loja virtual' });
  });

  it('registra o que faltou quando a venda externa passa do estoque', async () => {
    const result = await external('/movements', {
      idempotencyKey: 'pedido-2',
      code: '7891234567895',
      change: -5,
    });
    expect(result.json()).toMatchObject({ stock: 0, shortfall: 2 });
  });

  it('recebe a peça nova da loja virtual e não mexe no que já existe', async () => {
    const variant = { sku: 'SAP-37', size: '37', color: 'Rosa', stock: 5 };
    const product = { name: 'Sapatilha', priceCents: 6990, variants: [variant] };
    const first = await external('/products', product);
    expect(first.statusCode).toBe(201);
    expect(first.json()).toEqual({ created: 1 });

    // Mesmo SKU com outra caixa e outro saldo, mais um tamanho novo na mesma peça.
    const again = await external('/products', {
      ...product,
      priceCents: 100,
      variants: [
        { ...variant, sku: 'sap-37', stock: 99 },
        { ...variant, sku: 'SAP-38', size: '38', stock: 2 },
      ],
    });
    expect(again.json()).toEqual({ created: 1 });
    expect((await external('/products', product)).json()).toEqual({ created: 0 });

    const { items } = (await store.call('GET', '/products?search=sapatilha')).json();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      priceCents: 6990,
      active: true,
      variants: [
        { sku: 'SAP-37', stock: 5 },
        { sku: 'SAP-38', stock: 2 },
      ],
    });
  });

  it('chave revogada para de funcionar e não vale para outra loja', async () => {
    const other = await api.openStore('dono@lojadois.test', 'Loja Dois');
    const otherSecret = (await other.call('POST', '/integration-keys', { name: 'ERP' })).json()
      .secret;
    const result = await external(
      '/movements',
      { idempotencyKey: 'x', code: 'LEG-P', change: -1 },
      otherSecret,
    );
    expect(result.statusCode).toBe(404);

    const [key] = (await store.call('GET', '/integration-keys')).json();
    await store.call('DELETE', `/integration-keys/${key.id}`);
    expect((await external('/stock')).statusCode).toBe(401);
  });
});
