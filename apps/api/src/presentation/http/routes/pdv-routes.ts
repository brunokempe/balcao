import {
  adjustmentInput,
  fiscalSettingsInput,
  type DanfeDto,
  type FiscalSettingsDto,
  cashierInput,
  cancelSaleInput,
  dateRangeQuery,
  integrationKeyInput,
  movementQuery,
  productInput,
  productQuery,
  saleInput,
  stockQuery,
  type CreatedIntegrationKeyDto,
  type PageOf,
  type ProductDto,
  type SaleDto,
  type ScannedItemDto,
  type StockItemDto,
  type StockMovementDto,
  type TeamMemberDto,
} from '@balcao/contracts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { assertOwner } from '../../../application/access/access-service.ts';
import { DomainError } from '../../../domain/errors.ts';
import type { FiscalSettings } from '../../../domain/fiscal/document.ts';
import { NFE_NAMESPACE } from '../../../domain/fiscal/nfce.ts';
import type { Sale } from '../../../domain/sale.ts';
import type { Operator } from '../../../domain/store.ts';
import type { AppServices } from '../../services.ts';
import {
  toDanfeDto,
  toKeyDto,
  toMovementDto,
  toProductDto,
  toSaleDto,
  toStockItemDto,
} from '../presenters.ts';
import { SESSION_COOKIE } from './auth-routes.ts';

/** Suficiente para uma loja física; acima disso o caixa busca peça por peça. */
const CATALOG_LIMIT = 5000;
const toFiscalSettingsDto = (
  { storeId: _storeId, updatedAt: _updatedAt, ...settings }: FiscalSettings,
  hasCscToken: boolean,
): FiscalSettingsDto => ({ ...settings, hasCscToken });
const idOf = (params: unknown) => z.object({ id: z.uuid() }).parse(params).id;
const codeOf = (params: unknown) =>
  z.object({ code: z.string().trim().min(1).max(40) }).parse(params).code;

const paged = <T, R>(
  result: { items: T[]; total: number },
  { page, pageSize }: { page: number; pageSize: number },
  map: (item: T) => R,
): PageOf<R> => ({ items: result.items.map(map), total: result.total, page, pageSize });

/** Telas do caixa e da gestão. Tudo aqui exige sessão; cada consulta vale só para a loja dela. */
export async function pdvRoutes(app: FastifyInstance, { services }: { services: AppServices }) {
  const { access, catalog, sales, stock, integration, fiscal } = services;
  const operators = new WeakMap<FastifyRequest, Operator>();

  app.addHook('onRequest', async (request) => {
    operators.set(request, await access.authenticate(request.cookies[SESSION_COOKIE]));
  });
  const operatorOf = (request: FastifyRequest) => {
    const operator = operators.get(request);
    if (!operator) throw new Error('Sessão não carregada');
    return operator;
  };
  const ownerOf = (request: FastifyRequest) => {
    const operator = operatorOf(request);
    assertOwner(operator);
    return operator;
  };

  /* Peças */
  app.get('/products', async (request): Promise<PageOf<ProductDto>> => {
    const filter = productQuery.parse(request.query);
    return paged(await catalog.search(operatorOf(request).storeId, filter), filter, toProductDto);
  });
  app.get('/products/:id', async (request) =>
    toProductDto(await catalog.getById(operatorOf(request).storeId, idOf(request.params))),
  );
  app.post('/products', async (request, reply) => {
    const product = await catalog.create(
      ownerOf(request).storeId,
      productInput.parse(request.body),
    );
    return reply.status(201).send(toProductDto(product));
  });
  app.put('/products/:id', async (request) =>
    toProductDto(
      await catalog.update(
        ownerOf(request).storeId,
        idOf(request.params),
        productInput.parse(request.body),
      ),
    ),
  );
  app.delete('/products/:id', async (request, reply) => {
    await catalog.delete(ownerOf(request).storeId, idOf(request.params));
    return reply.status(204).send();
  });
  /** Catálogo ativo inteiro, para o caixa guardar e continuar bipando sem internet. */
  app.get('/catalog', async (request): Promise<ProductDto[]> => {
    const { items } = await catalog.search(operatorOf(request).storeId, {
      page: 1,
      pageSize: CATALOG_LIMIT,
    });
    return items.filter(({ active }) => active).map(toProductDto);
  });
  app.get('/codes/:code', async (request): Promise<ScannedItemDto> => {
    const { product, variant } = await catalog.findByCode(
      operatorOf(request).storeId,
      codeOf(request.params),
    );
    return { product: toProductDto(product), variant };
  });

  /* Vendas */
  /** Tenta a NFC-e logo depois da venda; se faltar dado, a venda vale e o motivo volta junto. */
  async function withNfce(storeId: string, sale: Sale): Promise<SaleDto> {
    try {
      return toSaleDto(sale, await fiscal.issue(storeId, sale.id));
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      return {
        ...toSaleDto(sale, await fiscal.findBySale(storeId, sale.id)),
        nfceError: error.message,
      };
    }
  }
  const saleWithNfce = async (storeId: string, sale: Sale) =>
    toSaleDto(sale, await fiscal.findBySale(storeId, sale.id));

  app.post('/sales', async (request, reply) => {
    const operator = operatorOf(request);
    const sale = await sales.register(operator, saleInput.parse(request.body));
    return reply.status(201).send(await withNfce(operator.storeId, sale));
  });
  app.get('/sales', async (request): Promise<PageOf<SaleDto>> => {
    const range = dateRangeQuery.parse(request.query);
    const { storeId } = operatorOf(request);
    const result = await sales.list(storeId, range);
    const documents = new Map(
      (
        await fiscal.listBySales(
          storeId,
          result.items.map(({ id }) => id),
        )
      ).map((document) => [document.saleId, document]),
    );
    return paged(result, range, (sale) => toSaleDto(sale, documents.get(sale.id) ?? null));
  });
  app.get('/sales/summary', async (request) => {
    const { from, to } = dateRangeQuery.parse(request.query);
    return sales.summary(operatorOf(request).storeId, { from, to });
  });
  app.get('/sales/:id', async (request) => {
    const { storeId } = operatorOf(request);
    return saleWithNfce(storeId, await sales.getById(storeId, idOf(request.params)));
  });
  app.post('/sales/:id/cancel', async (request) => {
    const owner = ownerOf(request);
    const id = idOf(request.params);
    const { reason } = cancelSaleInput.parse(request.body ?? {});
    // A NFC-e cancela primeiro: se a Sefaz recusar, a venda continua de pé, como a nota.
    await fiscal.cancel(owner, id, reason);
    return saleWithNfce(owner.storeId, await sales.cancel(owner, id, reason));
  });
  /** Emite de novo a NFC-e que não saiu (dados fiscais corrigidos, por exemplo). */
  app.post('/sales/:id/nfce', async (request) => {
    const { storeId } = operatorOf(request);
    const id = idOf(request.params);
    const document = await fiscal.issue(storeId, id);
    if (!document) {
      throw new DomainError('invalid', 'fiscal_off', 'A emissão de NFC-e está desligada.');
    }
    return toSaleDto(await sales.getById(storeId, id), document);
  });
  app.get('/sales/:id/danfe', async (request): Promise<DanfeDto> =>
    toDanfeDto(await fiscal.danfe(operatorOf(request).storeId, idOf(request.params))),
  );
  /** XML para o contador: a nota com o protocolo da Sefaz (nfeProc), como manda o leiaute. */
  app.get('/sales/:id/nfce.xml', async (request, reply) => {
    const { document } = await fiscal.danfe(ownerOf(request).storeId, idOf(request.params));
    const xml = document.protocolXml
      ? `<nfeProc xmlns="${NFE_NAMESPACE}" versao="4.00">${document.xml}${document.protocolXml}</nfeProc>`
      : document.xml;
    return reply
      .type('application/xml; charset=utf-8')
      .header('content-disposition', `attachment; filename="${document.accessKey}-nfce.xml"`)
      .send(`<?xml version="1.0" encoding="UTF-8"?>${xml}`);
  });

  /* Configuração fiscal */
  app.get('/fiscal/settings', async (request): Promise<FiscalSettingsDto | null> => {
    const { settings, hasCscToken } = await fiscal.getSettings(ownerOf(request));
    return settings ? toFiscalSettingsDto(settings, hasCscToken) : null;
  });
  app.put('/fiscal/settings', async (request): Promise<FiscalSettingsDto | null> => {
    const owner = ownerOf(request);
    await fiscal.saveSettings(owner, fiscalSettingsInput.parse(request.body));
    const { settings, hasCscToken } = await fiscal.getSettings(owner);
    return settings ? toFiscalSettingsDto(settings, hasCscToken) : null;
  });

  /* Estoque */
  app.get('/stock', async (request): Promise<PageOf<StockItemDto>> => {
    const filter = stockQuery.parse(request.query);
    return paged(await stock.list(operatorOf(request).storeId, filter), filter, toStockItemDto);
  });
  app.get('/stock/movements', async (request): Promise<PageOf<StockMovementDto>> => {
    const filter = movementQuery.parse(request.query);
    return paged(await stock.history(operatorOf(request).storeId, filter), filter, toMovementDto);
  });
  app.post('/stock/movements', async (request, reply) => {
    const operator = operatorOf(request);
    const movements = await stock.adjust(
      operator.storeId,
      operator.name,
      adjustmentInput.parse(request.body),
    );
    return reply.status(201).send(movements.map(toMovementDto));
  });

  /* Equipe */
  const toMember = ({ id, name, email, role }: TeamMemberDto): TeamMemberDto => ({
    id,
    name,
    email,
    role,
  });
  app.get('/team', async (request) =>
    (await access.listTeam(ownerOf(request).storeId)).map(toMember),
  );
  app.post('/team', async (request, reply) => {
    const member = await access.addCashier(ownerOf(request), cashierInput.parse(request.body));
    return reply.status(201).send(toMember(member));
  });
  app.delete('/team/:id', async (request, reply) => {
    await access.removeCashier(ownerOf(request), idOf(request.params));
    return reply.status(204).send();
  });

  /* Chaves de integração */
  app.get('/integration-keys', async (request) =>
    (await integration.list(ownerOf(request).storeId)).map(toKeyDto),
  );
  app.post('/integration-keys', async (request, reply): Promise<CreatedIntegrationKeyDto> => {
    const { name } = integrationKeyInput.parse(request.body);
    const { key, secret } = await integration.create(ownerOf(request).storeId, name);
    reply.status(201);
    return { key: toKeyDto(key), secret };
  });
  app.delete('/integration-keys/:id', async (request, reply) => {
    await integration.revoke(ownerOf(request).storeId, idOf(request.params));
    return reply.status(204).send();
  });
}
