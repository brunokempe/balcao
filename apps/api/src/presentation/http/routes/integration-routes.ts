import {
  externalMovementInput,
  externalProductInput,
  stockQuery,
  type ExternalMovementResultDto,
  type ExternalProductResultDto,
  type ExternalStockDto,
} from '@balcao/contracts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppServices } from '../../services.ts';

/**
 * API para outros sistemas da loja (v1), autenticada com `Authorization: Bearer <chave>`.
 * Mudanças que quebrem quem já integrou vão para uma v2; a v1 continua funcionando.
 */
export async function integrationRoutes(
  app: FastifyInstance,
  { services }: { services: AppServices },
) {
  const { catalog, integration, stock } = services;
  const sources = new WeakMap<FastifyRequest, { storeId: string; name: string }>();

  app.addHook('onRequest', async (request) => {
    sources.set(request, await integration.authenticate(request.headers.authorization));
  });
  const sourceOf = (request: FastifyRequest) => {
    const source = sources.get(request);
    if (!source) throw new Error('Chave não carregada');
    return source;
  };

  app.get('/stock', async (request): Promise<ExternalStockDto> => {
    const filter = stockQuery.parse(request.query);
    const { items, total } = await stock.list(sourceOf(request).storeId, filter);
    return {
      items: items.map(({ sku, barcode, stock: quantity }) => ({ sku, barcode, stock: quantity })),
      total,
      page: filter.page,
      pageSize: filter.pageSize,
    };
  });

  app.post('/products', async (request, reply): Promise<ExternalProductResultDto> => {
    const result = await catalog.register(
      sourceOf(request).storeId,
      externalProductInput.parse(request.body),
    );
    reply.status(result.created > 0 ? 201 : 200);
    return result;
  });

  app.post('/movements', async (request, reply): Promise<ExternalMovementResultDto> => {
    const source = sourceOf(request);
    const result = await stock.applyExternal(
      source.storeId,
      source.name,
      externalMovementInput.parse(request.body),
    );
    reply.status(result.replayed ? 200 : 201);
    return {
      sku: result.movement.sku,
      stock: result.movement.stockAfter,
      shortfall: result.shortfall,
      replayed: result.replayed,
    };
  });
}
