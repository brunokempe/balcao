import fastify, { type FastifyServerOptions } from 'fastify';
import { loadEnv } from '../infrastructure/config/env.ts';
import { configureApp } from '../presentation/http/app.ts';
import { makeContainer } from './container.ts';

const env = loadEnv();

/** Confia só nos `hops` proxies mais próximos, para ninguém forjar o próprio IP. */
const trustHops = (hops: number) => (_address: string, hop: number) => hop < hops;
const options: FastifyServerOptions = {
  logger: true,
  trustProxy: typeof env.TRUST_PROXY === 'number' ? trustHops(env.TRUST_PROXY) : env.TRUST_PROXY,
};

const app = fastify(options);
const container = makeContainer(env, app.log);
await configureApp(app, container.services, { publicUrl: env.PUBLIC_URL });
await app.listen({ host: env.HOST, port: env.PORT });

// NFC-e emitidas em contingência precisam chegar à Sefaz em até 24 horas.
const FISCAL_INTERVAL_MS = 60_000;
let fiscalTimer: NodeJS.Timeout;
async function transmitPending() {
  try {
    await container.services.fiscal.transmitPending();
  } catch (error) {
    app.log.error({ err: error }, 'Falha ao transmitir NFC-e em contingência');
  }
  fiscalTimer = setTimeout(transmitPending, FISCAL_INTERVAL_MS);
}
void transmitPending();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    clearTimeout(fiscalTimer);
    await app.close();
    container.close();
    process.exit(0);
  });
}
