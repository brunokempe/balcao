import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fastify from 'fastify';
import type { ProductCommand } from '../src/application/catalog/catalog-service.ts';
import { loadEnv } from '../src/infrastructure/config/env.ts';
import { makeScryptHasher } from '../src/infrastructure/security/password-hasher.ts';
import { makeContainer, type ContainerOverrides } from '../src/main/container.ts';
import { configureApp } from '../src/presentation/http/app.ts';

export const PASSWORD = 'senha-de-teste';

export async function startApi(overrides: ContainerOverrides = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'balcao-'));
  const env = loadEnv({ NODE_ENV: 'test', DATA_DIR: dataDir });
  const silent = { error: () => {}, warn: () => {} };
  const container = makeContainer(env, silent, {
    databasePath: ':memory:',
    passwords: makeScryptHasher(2 ** 10),
    ...overrides,
  });
  const app = fastify();
  await configureApp(app, container.services, {
    publicUrl: 'http://localhost:5174',
    webDir: join(dataDir, 'sem-tela'),
  });

  /** Cria uma loja nova e devolve um cliente HTTP já conectado como dono dela. */
  async function openStore(email: string, storeName = 'Loja Teste') {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { storeName, ownerName: 'Dona', email, password: PASSWORD },
    });
    if (response.statusCode !== 201) throw new Error(response.body);
    const cookies = Object.fromEntries(response.cookies.map(({ name, value }) => [name, value]));
    const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
      app.inject({ method, url: `/api${url}`, cookies, ...(payload && { payload }) });
    return { operator: response.json(), call };
  }

  return {
    app,
    services: container.services,
    openStore,
    async close() {
      await app.close();
      container.close();
    },
  };
}

export type Api = Awaited<ReturnType<typeof startApi>>;
export type StoreClient = Awaited<ReturnType<Api['openStore']>>;

export const legging = (changes: Partial<ProductCommand> = {}): ProductCommand => ({
  name: 'Legging Fitness',
  priceCents: 10000,
  active: true,
  variants: [
    { sku: 'LEG-P', barcode: '7891234567895', size: 'P', color: 'Preto', stock: 3 },
    { sku: 'LEG-M', barcode: '', size: 'M', color: 'Preto', stock: 1 },
  ],
  ...changes,
});

export const sale = (
  items: { variantId: string; quantity: number }[],
  changes: Record<string, unknown> = {},
) => ({ clientId: crypto.randomUUID(), items, method: 'pix', ...changes });

export const today = () => {
  const from = new Date(Date.now() - 86_400_000).toISOString();
  const to = new Date(Date.now() + 86_400_000).toISOString();
  return `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
};
