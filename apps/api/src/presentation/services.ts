import type { AccessService } from '../application/access/access-service.ts';
import type { CatalogService } from '../application/catalog/catalog-service.ts';
import type { FiscalService } from '../application/fiscal/fiscal-service.ts';
import type { IntegrationService } from '../application/integration/integration-service.ts';
import type { SalesService } from '../application/sales/sales-service.ts';
import type { StockService } from '../application/stock/stock-service.ts';

/** Tudo o que a camada HTTP usa da aplicação. Quem monta é o `main`. */
export interface AppServices {
  access: AccessService;
  catalog: CatalogService;
  sales: SalesService;
  stock: StockService;
  integration: IntegrationService;
  fiscal: FiscalService;
}
