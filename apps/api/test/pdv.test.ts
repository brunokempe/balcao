import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD, legging, sale, startApi, today, type Api, type StoreClient } from './support.ts';

let api: Api;
let store: StoreClient;
beforeEach(async () => {
  api = await startApi();
  store = await api.openStore('dona@lojaum.test', 'Loja Um');
});
afterEach(() => api.close());

async function createLegging() {
  const response = await store.call('POST', '/products', legging());
  expect(response.statusCode).toBe(201);
  const product = response.json();
  return { product, small: product.variants[0], medium: product.variants[1] };
}

const stockOf = async (productId: string) =>
  (await store.call('GET', `/products/${productId}`))
    .json()
    .variants.map(({ stock }: { stock: number }) => stock);

describe('acesso', () => {
  it('protege as rotas do caixa', async () => {
    for (const url of [
      '/api/products',
      '/api/sales/summary',
      '/api/stock',
      '/api/integration-keys',
    ]) {
      expect((await api.app.inject({ url })).statusCode).toBe(401);
    }
  });

  it('entra com a senha e recusa e-mail repetido', async () => {
    const signIn = await api.app.inject({
      method: 'POST',
      url: '/api/auth/session',
      payload: { email: 'DONA@lojaum.test', password: PASSWORD },
    });
    expect(signIn.json()).toMatchObject({ storeName: 'Loja Um', role: 'owner' });
    await expect(api.openStore('dona@lojaum.test')).rejects.toThrow(/email_exists/);
  });
});

describe('peças e código de barras', () => {
  it('gera código interno para quem não tem e encontra pelo código ou pelo SKU', async () => {
    const { small, medium } = await createLegging();
    expect(medium.barcode).toMatch(/^20\d{11}$/);
    const byBarcode = await store.call('GET', `/codes/${small.barcode}`);
    expect(byBarcode.json().variant.sku).toBe('LEG-P');
    const bySku = await store.call('GET', '/codes/leg-m');
    expect(bySku.json().variant.id).toBe(medium.id);
    expect((await store.call('GET', '/codes/000')).statusCode).toBe(404);
  });

  it('recusa código de barras repetido na mesma loja', async () => {
    await createLegging();
    const repeated = await store.call(
      'POST',
      '/products',
      legging({
        name: 'Outra',
        variants: [{ sku: 'OUT-1', barcode: '7891234567895', size: 'U', color: 'Azul', stock: 1 }],
      }),
    );
    expect(repeated.json().error.code).toBe('barcode_exists');
  });

  it('não muda o estoque pela edição da peça', async () => {
    const { product, small, medium } = await createLegging();
    await store.call('PUT', `/products/${product.id}`, {
      ...legging({ name: 'Legging Nova' }),
      variants: [
        { ...small, stock: 50 },
        { ...medium, stock: 50 },
      ],
    });
    expect(await stockOf(product.id)).toEqual([3, 1]);
  });
});

describe('vendas', () => {
  it('baixa o estoque, numera e soma no resumo do dia', async () => {
    const { product, small } = await createLegging();
    const first = await store.call('POST', '/sales', sale([{ variantId: small.id, quantity: 2 }]));
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ number: 1, totalCents: 20000 });
    const second = await store.call(
      'POST',
      '/sales',
      sale([{ variantId: small.id, quantity: 1 }], {
        method: 'cash',
        receivedCents: 15000,
        discountCents: 1000,
      }),
    );
    expect(second.json()).toMatchObject({ number: 2, totalCents: 9000 });
    expect(second.json().payment.changeCents).toBe(6000);
    expect(await stockOf(product.id)).toEqual([0, 1]);

    const summary = (await store.call('GET', `/sales/summary?${today()}`)).json();
    expect(summary).toMatchObject({ salesCount: 2, totalCents: 29000, itemsCount: 3 });
    expect(summary.byMethod).toMatchObject({ pix: 20000, cash: 9000 });
  });

  it('não vende mais do que há e não grava nada da venda', async () => {
    const { product, small, medium } = await createLegging();
    const response = await store.call(
      'POST',
      '/sales',
      sale([
        { variantId: small.id, quantity: 1 },
        { variantId: medium.id, quantity: 2 },
      ]),
    );
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('insufficient_stock');
    expect(await stockOf(product.id)).toEqual([3, 1]);
  });

  it('repetir o envio devolve a mesma venda', async () => {
    const { product, small } = await createLegging();
    const payload = sale([{ variantId: small.id, quantity: 1 }]);
    const first = await store.call('POST', '/sales', payload);
    const again = await store.call('POST', '/sales', payload);
    expect(again.json().id).toBe(first.json().id);
    expect(await stockOf(product.id)).toEqual([2, 1]);
  });

  it('cancelar devolve as peças uma vez só', async () => {
    const { product, small } = await createLegging();
    const { id } = (
      await store.call('POST', '/sales', sale([{ variantId: small.id, quantity: 2 }]))
    ).json();
    const canceled = await store.call('POST', `/sales/${id}/cancel`, { reason: 'Desistiu' });
    expect(canceled.json()).toMatchObject({ status: 'canceled', cancelReason: 'Desistiu' });
    expect((await store.call('POST', `/sales/${id}/cancel`, {})).statusCode).toBe(409);
    expect(await stockOf(product.id)).toEqual([3, 1]);
    const history = (await store.call('GET', '/stock/movements')).json();
    expect(history.items.map(({ kind }: { kind: string }) => kind)).toEqual([
      'sale_canceled',
      'sale',
    ]);
  });
});

describe('venda feita sem internet', () => {
  it('entra com a hora do caixa, zera o estoque que faltou e não duplica', async () => {
    const { product, medium } = await createLegging();
    const soldAt = new Date(Date.now() - 3_600_000).toISOString();
    const payload = sale([{ variantId: medium.id, quantity: 3 }], { offline: { soldAt } });
    const response = await store.call('POST', '/sales', payload);
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ offline: true, createdAt: soldAt });
    expect(response.json().items[0].missing).toBe(2);
    expect(await stockOf(product.id)).toEqual([3, 0]);
    expect((await store.call('POST', '/sales', payload)).json().id).toBe(response.json().id);

    await store.call('POST', `/sales/${response.json().id}/cancel`, {});
    expect(await stockOf(product.id)).toEqual([3, 1]);
  });

  it('recusa venda guardada há mais de 7 dias', async () => {
    const { small } = await createLegging();
    const soldAt = new Date(Date.now() - 8 * 86_400_000).toISOString();
    const response = await store.call(
      'POST',
      '/sales',
      sale([{ variantId: small.id, quantity: 1 }], { offline: { soldAt } }),
    );
    expect(response.json().error.code).toBe('offline_too_old');
  });
});

describe('uma loja não enxerga a outra', () => {
  it('não lê, não vende e não edita peça de outra loja', async () => {
    const { product, small } = await createLegging();
    const other = await api.openStore('dono@lojadois.test', 'Loja Dois');
    expect((await other.call('GET', `/products/${product.id}`)).statusCode).toBe(404);
    expect((await other.call('GET', `/codes/${small.barcode}`)).statusCode).toBe(404);
    expect((await other.call('GET', '/products')).json().total).toBe(0);
    const stolen = await other.call('POST', '/sales', sale([{ variantId: small.id, quantity: 1 }]));
    expect(stolen.statusCode).toBe(404);
    expect((await other.call('PUT', `/products/${product.id}`, legging())).statusCode).toBe(404);
    expect(await stockOf(product.id)).toEqual([3, 1]);
  });

  it('o mesmo código de barras pode existir em lojas diferentes', async () => {
    await createLegging();
    const other = await api.openStore('dono@lojadois.test', 'Loja Dois');
    expect((await other.call('POST', '/products', legging())).statusCode).toBe(201);
  });
});

describe('equipe', () => {
  it('dono cadastra a pessoa do caixa, que vende mas não gerencia', async () => {
    const { small } = await createLegging();
    const added = await store.call('POST', '/team', {
      name: 'Ana do Caixa',
      email: 'ana@lojaum.test',
      password: PASSWORD,
    });
    expect(added.statusCode).toBe(201);
    expect(JSON.stringify(added.json())).not.toContain('password');

    const login = await api.app.inject({
      method: 'POST',
      url: '/api/auth/session',
      payload: { email: 'ana@lojaum.test', password: PASSWORD },
    });
    expect(login.json()).toMatchObject({ role: 'cashier', storeName: 'Loja Um' });
    const cookies = Object.fromEntries(login.cookies.map(({ name, value }) => [name, value]));
    const asCashier = (method: 'GET' | 'POST', url: string, payload?: object) =>
      api.app.inject({ method, url: `/api${url}`, cookies, ...(payload && { payload }) });

    const sold = await asCashier('POST', '/sales', sale([{ variantId: small.id, quantity: 1 }]));
    expect(sold.json().operator.name).toBe('Ana do Caixa');
    expect((await asCashier('POST', `/sales/${sold.json().id}/cancel`, {})).statusCode).toBe(403);
    expect((await asCashier('POST', '/products', legging())).statusCode).toBe(403);
    expect((await asCashier('GET', '/team')).statusCode).toBe(403);

    await store.call('DELETE', `/team/${added.json().id}`);
    expect((await asCashier('GET', '/products')).statusCode).toBe(401);
  });

  it('não remove quem é dono nem pessoa de outra loja', async () => {
    const team = (await store.call('GET', '/team')).json();
    expect((await store.call('DELETE', `/team/${team[0].id}`)).statusCode).toBe(404);
    const other = await api.openStore('dono@lojadois.test', 'Loja Dois');
    const stranger = (
      await other.call('POST', '/team', { name: 'Bia', email: 'bia@dois.test', password: PASSWORD })
    ).json();
    expect((await store.call('DELETE', `/team/${stranger.id}`)).statusCode).toBe(404);
  });
});

describe('catálogo para uso sem internet', () => {
  it('devolve só as peças à venda da loja', async () => {
    await createLegging();
    await store.call(
      'POST',
      '/products',
      legging({
        name: 'Pausada',
        active: false,
        variants: [{ sku: 'PAU-1', barcode: '', size: 'U', color: 'Azul', stock: 1 }],
      }),
    );
    const catalog = (await store.call('GET', '/catalog')).json();
    expect(catalog.map(({ name }: { name: string }) => name)).toEqual(['Legging Fitness']);
  });
});
