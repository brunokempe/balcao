import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import type { AppServices } from '../services.ts';
import { handleError } from './error-handler.ts';
import { authRoutes } from './routes/auth-routes.ts';
import { integrationRoutes } from './routes/integration-routes.ts';
import { pdvRoutes } from './routes/pdv-routes.ts';

const DEFAULT_WEB_DIR = fileURLToPath(new URL('../../../../pdv/dist', import.meta.url));

export interface AppOptions {
  publicUrl: string;
  webDir?: string;
}

export async function configureApp(
  app: FastifyInstance,
  services: AppServices,
  options: AppOptions,
) {
  const usesHttps = options.publicUrl.startsWith('https:');
  const webDir = options.webDir ?? DEFAULT_WEB_DIR;

  app.setErrorHandler(handleError);
  await app.register(helmet, {
    hsts: usesHttps,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        fontSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: usesHttps ? [] : null,
      },
    },
  });
  await app.register(cookie);
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });

  await app.register(authRoutes, { prefix: '/api/auth', services, secureCookies: usesHttps });
  await app.register(pdvRoutes, { prefix: '/api', services });
  await app.register(integrationRoutes, { prefix: '/api/integration/v1', services });

  // O caixa é uma aplicação de página única: qualquer endereço fora da API abre o index.html.
  if (existsSync(webDir)) {
    await app.register(fastifyStatic, { root: webDir, wildcard: false });
    app.setNotFoundHandler((request, reply) =>
      request.method === 'GET' && !request.url.startsWith('/api/')
        ? reply.sendFile('index.html')
        : reply
            .status(404)
            .send({ error: { code: 'not_found', message: 'Endereço não encontrado.' } }),
    );
  } else {
    app.setNotFoundHandler((_request, reply) =>
      reply.status(404).send({ error: { code: 'not_found', message: 'Endereço não encontrado.' } }),
    );
  }
  return app;
}
