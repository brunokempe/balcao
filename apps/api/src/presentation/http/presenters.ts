import type {
  DanfeDto,
  IntegrationKeyDto,
  NfceSummaryDto,
  ProductDto,
  SaleDto,
  StockItemDto,
  StockMovementDto,
} from '@balcao/contracts';
import type { Product } from '../../domain/catalog.ts';
import type { NfceDocument } from '../../domain/fiscal/document.ts';
import type { FiscalEmitter } from '../../domain/fiscal/nfce.ts';
import type { Sale } from '../../domain/sale.ts';
import type { StockItem, StockMovement } from '../../domain/stock.ts';
import type { IntegrationKey } from '../../domain/store.ts';

/* Os ids de loja e de envio ficam só na API: o caixa não precisa deles. */

export const toProductDto = ({ storeId: _storeId, ...product }: Product): ProductDto => product;

export const toNfceSummary = (document: NfceDocument): NfceSummaryDto => ({
  status: document.status,
  environment: document.environment,
  series: document.series,
  number: document.number,
  accessKey: document.accessKey,
  statusCode: document.statusCode,
  statusMessage: document.statusMessage,
  protocolNumber: document.protocolNumber,
  authorizedAt: document.authorizedAt,
});

export const toSaleDto = (
  { storeId: _storeId, clientId: _clientId, ...sale }: Sale,
  nfce: NfceDocument | null = null,
): SaleDto => ({ ...sale, nfce: nfce ? toNfceSummary(nfce) : null });

export const toDanfeDto = ({
  document,
  emitter,
  sale,
}: {
  document: NfceDocument;
  emitter: FiscalEmitter;
  sale: Sale;
}): DanfeDto => ({
  nfce: {
    ...toNfceSummary(document),
    emissionType: document.emissionType,
    issuedAt: document.issuedAt,
    qrCodeUrl: document.qrCodeUrl,
    lookupUrl: document.lookupUrl,
  },
  emitter,
  sale: toSaleDto(sale, document),
});

export const toStockItemDto = (item: StockItem): StockItemDto => item;

export const toMovementDto = ({
  storeId: _storeId,
  ...movement
}: StockMovement): StockMovementDto => movement;

export const toKeyDto = ({ storeId: _storeId, ...key }: IntegrationKey): IntegrationKeyDto => key;
