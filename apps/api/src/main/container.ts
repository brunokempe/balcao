import { join } from 'node:path';
import { makeAccessService } from '../application/access/access-service.ts';
import { makeCatalogService } from '../application/catalog/catalog-service.ts';
import { makeFiscalService } from '../application/fiscal/fiscal-service.ts';
import { makeIntegrationService } from '../application/integration/integration-service.ts';
import type { Clock, Logger, PasswordHasher, SefazGateway } from '../application/ports/gateways.ts';
import { makeSalesService } from '../application/sales/sales-service.ts';
import { makeStockService } from '../application/stock/stock-service.ts';
import type { Env } from '../infrastructure/config/env.ts';
import {
  makeStoreRepository,
  makeUserRepository,
} from '../infrastructure/database/access-repositories.ts';
import { makeCatalogRepository } from '../infrastructure/database/catalog-repository.ts';
import { openDatabase } from '../infrastructure/database/connection.ts';
import { makeFiscalRepository } from '../infrastructure/database/fiscal-repository.ts';
import { makeIntegrationKeyRepository } from '../infrastructure/database/integration-key-repository.ts';
import { makeSaleRepository } from '../infrastructure/database/sale-repository.ts';
import { makeStockRepository } from '../infrastructure/database/stock-repository.ts';
import { nfceSigner } from '../infrastructure/fiscal/nfce-signer.ts';
import { makeSefazGateway } from '../infrastructure/fiscal/sefaz-gateway.ts';
import { makeSimulatedSefaz } from '../infrastructure/fiscal/simulated-sefaz.ts';
import { makeScryptHasher } from '../infrastructure/security/password-hasher.ts';
import { makeSecretBox } from '../infrastructure/security/secret-box.ts';
import { tokenGenerator } from '../infrastructure/security/token-generator.ts';
import type { AppServices } from '../presentation/services.ts';

export interface ContainerOverrides {
  databasePath?: string;
  clock?: Clock;
  passwords?: PasswordHasher;
  /** Sefaz simulada nos testes. */
  sefaz?: SefazGateway;
}

/** Só para desenvolvimento: em produção a chave vem de FISCAL_SECRET_KEY (o env exige). */
const DEV_SECRET_KEY = Buffer.alloc(32, 'balcao-desenvolvimento').toString('base64');
const SOFTWARE_VERSION = 'Balcao 0.1';

export interface Container {
  services: AppServices;
  close(): void;
}

/** Único lugar que conhece as implementações concretas e as liga aos casos de uso. */
export function makeContainer(
  env: Env,
  logger: Logger,
  overrides: ContainerOverrides = {},
): Container {
  const clock = overrides.clock ?? (() => new Date());
  const tokens = tokenGenerator;
  const db = openDatabase(overrides.databasePath ?? join(env.DATA_DIR, 'balcao.db'));
  const catalog = makeCatalogRepository(db);
  const sales = makeSaleRepository(db);
  const fiscal = makeFiscalRepository(db, makeSecretBox(env.FISCAL_SECRET_KEY ?? DEV_SECRET_KEY));

  return {
    close: () => db.close(),
    services: {
      access: makeAccessService({
        stores: makeStoreRepository(db),
        users: makeUserRepository(db),
        passwords: overrides.passwords ?? makeScryptHasher(),
        tokens,
        clock,
      }),
      catalog: makeCatalogService({ catalog, tokens, clock }),
      sales: makeSalesService({ sales, catalog, tokens, clock }),
      fiscal: makeFiscalService({
        fiscal,
        sales,
        catalog,
        signer: nfceSigner,
        sefaz: overrides.sefaz ?? (env.SEFAZ_SIMULATOR ? makeSimulatedSefaz() : makeSefazGateway()),
        tokens,
        clock,
        logger,
        technicalContact: technicalContact(env),
        softwareVersion: SOFTWARE_VERSION,
      }),
      stock: makeStockService({ stock: makeStockRepository(db), tokens, clock, logger }),
      integration: makeIntegrationService({
        keys: makeIntegrationKeyRepository(db),
        tokens,
        clock,
      }),
    },
  };
}

function technicalContact({ TECH_CNPJ, TECH_CONTACT, TECH_EMAIL, TECH_PHONE }: Env) {
  if (!TECH_CNPJ || !TECH_CONTACT || !TECH_EMAIL || !TECH_PHONE) return null;
  return { cnpj: TECH_CNPJ, name: TECH_CONTACT, email: TECH_EMAIL, phone: TECH_PHONE };
}
