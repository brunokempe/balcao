import { DomainError, notFound } from '../../domain/errors.ts';
import {
  CANCEL_WINDOW_MS,
  fiscalReason,
  type FiscalSecrets,
  type FiscalSettings,
  type NfceDocument,
} from '../../domain/fiscal/document.ts';
import {
  distributeDiscount,
  type Environment,
  type FiscalEmitter,
  type NfceDraft,
} from '../../domain/fiscal/nfce.ts';
import type { Sale } from '../../domain/sale.ts';
import type { Operator } from '../../domain/store.ts';
import { assertOwner } from '../access/access-service.ts';
import type {
  AuthorizationResult,
  Clock,
  Logger,
  NfceSigner,
  SefazGateway,
  TokenGenerator,
} from '../ports/gateways.ts';
import type { CatalogRepository, FiscalRepository, SaleRepository } from '../ports/repositories.ts';

export interface FiscalSettingsCommand {
  enabled: boolean;
  environment: Environment;
  series: number;
  emitter: FiscalEmitter;
  cscId: string;
  /** Vazio mantém o token já guardado. */
  cscToken: string;
  /** Ausente mantém o certificado já guardado. */
  certificate: { base64: string; password: string } | null;
}

interface Dependencies {
  fiscal: FiscalRepository;
  sales: SaleRepository;
  catalog: CatalogRepository;
  signer: NfceSigner;
  sefaz: SefazGateway;
  tokens: TokenGenerator;
  clock: Clock;
  logger: Logger;
  technicalContact: NfceDraft['technicalContact'];
  softwareVersion: string;
}

const CONTINGENCY_REASON = 'Sem comunicacao com a Sefaz no momento da venda';
const PENDING_BATCH = 50;

const fiscalError = (code: string, message: string) => new DomainError('invalid', code, message);

/** NFC-e emitida direto na Sefaz: a nota sai junto com a venda, ou em contingência. */
export function makeFiscalService(deps: Dependencies) {
  const { fiscal, sales, catalog, signer, sefaz, tokens, clock, logger } = deps;

  async function loadReady(storeId: string) {
    const settings = await fiscal.getSettings(storeId);
    if (!settings?.enabled) return null;
    const secrets = await fiscal.getSecrets(storeId);
    if (!secrets || !settings.certificate) {
      throw fiscalError(
        'fiscal_incomplete',
        'Falta o certificado ou o CSC na configuração fiscal.',
      );
    }
    return { settings, secrets };
  }

  /** Converte a venda nos dados da nota, com os dados fiscais atuais de cada peça. */
  async function draftFor(
    sale: Sale,
    settings: FiscalSettings,
    number: number,
    contingency: NfceDraft['contingency'],
  ): Promise<NfceDraft> {
    const found = await catalog.findVariants(
      sale.storeId,
      sale.items.map(({ variantId }) => variantId),
    );
    const taxesByVariant = new Map(
      found.map(({ product, variant }) => [variant.id, product.taxes]),
    );
    const discounts = distributeDiscount(
      sale.items.map(({ quantity, unitPriceCents }) => quantity * unitPriceCents),
      sale.discountCents,
    );
    const items = sale.items.map((item, index) => {
      const taxes = taxesByVariant.get(item.variantId);
      if (!taxes) {
        throw fiscalError(
          'nfce_taxes',
          `${item.productName} está sem NCM e dados fiscais. Preencha na tela da peça e emita de novo.`,
        );
      }
      return {
        code: item.sku,
        gtin: item.barcode,
        description: `${item.productName} ${item.size} ${item.color}`,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
        discountCents: discounts[index] ?? 0,
        taxes,
      };
    });
    const paid = sale.payment.receivedCents ?? sale.totalCents;
    return {
      environment: settings.environment,
      series: settings.series,
      number,
      issuedAt: contingency ? clock() : new Date(sale.createdAt),
      contingency,
      emitter: settings.emitter,
      items,
      payments: [{ method: sale.payment.method, amountCents: paid }],
      changeCents: sale.payment.changeCents,
      consumer: sale.customerCpf ? { cpf: sale.customerCpf, name: null } : null,
      technicalContact: deps.technicalContact,
      softwareVersion: deps.softwareVersion,
    };
  }

  function apply(document: NfceDocument, result: AuthorizationResult, now: Date): NfceDocument {
    const attempts = document.attempts + 1;
    if (result.kind === 'authorized') {
      return {
        ...document,
        status: 'authorized',
        protocolXml: result.protocolXml,
        protocolNumber: result.protocolNumber,
        statusCode: result.statusCode,
        statusMessage: result.message,
        authorizedAt: result.receivedAt || now.toISOString(),
        attempts,
      };
    }
    if (result.kind === 'rejected') {
      return {
        ...document,
        status: 'rejected',
        statusCode: result.statusCode,
        statusMessage: result.message,
        attempts,
      };
    }
    return { ...document, statusMessage: result.message, attempts };
  }

  async function issue(storeId: string, saleId: string): Promise<NfceDocument | null> {
    const ready = await loadReady(storeId);
    if (!ready) return null;
    const { settings, secrets } = ready;
    const sale = await sales.findById(storeId, saleId);
    if (!sale) throw notFound('Venda');
    if (sale.status !== 'completed') {
      throw fiscalError('sale_canceled', 'Venda cancelada não emite NFC-e.');
    }

    const existing = await fiscal.findBySale(storeId, saleId);
    if (existing && existing.status !== 'rejected') return existing;
    // Nota recusada ainda não existe para a Sefaz: o mesmo número pode ser usado de novo.
    const number =
      existing?.number ?? (await fiscal.nextNumber(storeId, settings.environment, settings.series));

    const signed = signer.sign(
      await draftFor(sale, settings, number, null),
      secrets,
      settings.cscId,
    );
    const base: NfceDocument = {
      id: existing?.id ?? tokens.id(),
      storeId,
      saleId,
      environment: settings.environment,
      series: settings.series,
      number,
      accessKey: signed.accessKey,
      emissionType: 1,
      status: 'rejected',
      totalCents: signed.totalCents,
      xml: signed.xml,
      protocolXml: null,
      protocolNumber: null,
      statusCode: null,
      statusMessage: null,
      qrCodeUrl: signed.qrCodeUrl,
      lookupUrl: signed.lookupUrl,
      issuedAt: sale.createdAt,
      authorizedAt: null,
      canceledAt: null,
      cancelXml: null,
      attempts: existing?.attempts ?? 0,
    };
    const result = await sefaz.authorize(base, secrets, settings.environment);
    if (result.kind !== 'unavailable') {
      const document = apply(base, result, clock());
      await fiscal.save(document);
      return document;
    }

    // Sefaz fora do ar: a nota sai em contingência, com nova chave, e é transmitida depois.
    const now = clock();
    const offline = signer.sign(
      await draftFor(sale, settings, number, { since: now, reason: CONTINGENCY_REASON }),
      secrets,
      settings.cscId,
    );
    const document: NfceDocument = {
      ...base,
      accessKey: offline.accessKey,
      emissionType: 9,
      status: 'contingency',
      xml: offline.xml,
      qrCodeUrl: offline.qrCodeUrl,
      statusMessage: result.message,
      issuedAt: now.toISOString(),
      attempts: base.attempts + 1,
    };
    await fiscal.save(document);
    logger.warn({ storeId, saleId, reason: result.message }, 'NFC-e emitida em contingência');
    return document;
  }

  return {
    issue,

    async getSettings(owner: Operator) {
      assertOwner(owner);
      const settings = await fiscal.getSettings(owner.storeId);
      const secrets = settings ? await fiscal.getSecrets(owner.storeId) : null;
      return { settings, hasCscToken: Boolean(secrets?.cscToken) };
    },

    async saveSettings(owner: Operator, command: FiscalSettingsCommand) {
      assertOwner(owner);
      const current = await fiscal.getSecrets(owner.storeId);
      const previous = await fiscal.getSettings(owner.storeId);
      const certificateBase64 = command.certificate?.base64 ?? current?.certificateBase64;
      const certificatePassword = command.certificate?.password ?? current?.certificatePassword;
      const cscToken = command.cscToken || current?.cscToken || '';

      let certificate = previous?.certificate ?? null;
      if (command.certificate) {
        const inspected = signer.inspectCertificate({
          certificateBase64: command.certificate.base64,
          certificatePassword: command.certificate.password,
        });
        const emitterCnpj = command.emitter.cnpj.replace(/\D/g, '');
        if (inspected.cnpj && inspected.cnpj !== emitterCnpj) {
          throw fiscalError(
            'certificate_cnpj',
            `O certificado é do CNPJ ${inspected.cnpj}, diferente do CNPJ da loja.`,
          );
        }
        certificate = { cnpj: inspected.cnpj, validUntil: inspected.validUntil.toISOString() };
      }
      if (command.enabled && (!certificateBase64 || !cscToken || !certificate)) {
        throw fiscalError(
          'fiscal_incomplete',
          'Para ligar a emissão, envie o certificado A1 e informe o CSC da Sefaz.',
        );
      }
      const secrets: FiscalSecrets | undefined =
        certificateBase64 && certificatePassword !== undefined
          ? { cscToken, certificateBase64, certificatePassword }
          : undefined;
      await fiscal.saveSettings(
        {
          storeId: owner.storeId,
          enabled: command.enabled,
          environment: command.environment,
          series: command.series,
          emitter: command.emitter,
          cscId: command.cscId,
          certificate,
          updatedAt: clock().toISOString(),
        },
        secrets,
      );
      return fiscal.getSettings(owner.storeId);
    },

    findBySale: (storeId: string, saleId: string) => fiscal.findBySale(storeId, saleId),
    listBySales: (storeId: string, saleIds: string[]) => fiscal.listBySales(storeId, saleIds),

    /** Dados para imprimir o DANFE: a nota e o emitente, sem nenhum segredo. */
    async danfe(storeId: string, saleId: string) {
      const [document, settings, sale] = await Promise.all([
        fiscal.findBySale(storeId, saleId),
        fiscal.getSettings(storeId),
        sales.findById(storeId, saleId),
      ]);
      if (!document || !settings || !sale) throw notFound('NFC-e');
      return { document, emitter: settings.emitter, sale };
    },

    /** Cancela na Sefaz. Chamado antes de cancelar a venda: se a nota não cancelar, a venda fica. */
    async cancel(owner: Operator, saleId: string, reason: string) {
      assertOwner(owner);
      const document = await fiscal.findBySale(owner.storeId, saleId);
      if (!document || document.status === 'rejected' || document.status === 'canceled') return;
      if (document.status === 'contingency') {
        throw new DomainError(
          'conflict',
          'nfce_pending',
          'A NFC-e desta venda ainda não chegou à Sefaz. Aguarde a transmissão para cancelar.',
        );
      }
      const now = clock();
      if (
        now.getTime() - new Date(document.authorizedAt ?? document.issuedAt).getTime() >
        CANCEL_WINDOW_MS
      ) {
        throw new DomainError(
          'conflict',
          'nfce_cancel_window',
          'Passaram mais de 30 minutos: a Sefaz não aceita cancelar esta NFC-e. Faça a troca ou devolução com o contador.',
        );
      }
      const ready = await loadReady(owner.storeId);
      if (!ready) throw fiscalError('fiscal_off', 'A emissão de NFC-e está desligada.');
      const signedEvent = signer.signCancellation(
        {
          accessKey: document.accessKey,
          cnpj: ready.settings.emitter.cnpj,
          environment: document.environment,
          protocolNumber: document.protocolNumber ?? '',
          reason: fiscalReason(reason, 'Venda cancelada a pedido do cliente'),
          at: now,
        },
        ready.secrets,
      );
      const result = await sefaz.sendEvent(signedEvent, ready.secrets, document.environment);
      if (result.kind !== 'registered') {
        throw new DomainError(
          'conflict',
          'nfce_cancel_refused',
          `A Sefaz não cancelou a NFC-e: ${result.message}. A venda continua valendo.`,
        );
      }
      await fiscal.save({
        ...document,
        status: 'canceled',
        canceledAt: now.toISOString(),
        cancelXml: result.eventXml,
        statusCode: result.statusCode,
        statusMessage: result.message,
      });
    },

    /** Rotina de fundo: transmite as notas de contingência das lojas, em ordem. */
    async transmitPending() {
      for (const document of await fiscal.pendingContingency(PENDING_BATCH)) {
        const secrets = await fiscal.getSecrets(document.storeId);
        if (!secrets) continue;
        const result = await sefaz.authorize(document, secrets, document.environment);
        if (result.kind === 'unavailable') {
          await fiscal.save({
            ...document,
            attempts: document.attempts + 1,
            statusMessage: result.message,
          });
          return;
        }
        const updated = apply(document, result, clock());
        await fiscal.save(updated);
        if (updated.status === 'rejected') {
          logger.error(
            { storeId: document.storeId, accessKey: document.accessKey, reason: result.message },
            'NFC-e de contingência recusada: precisa de correção e reenvio com o mesmo número',
          );
        }
      }
    },
  };
}

export type FiscalService = ReturnType<typeof makeFiscalService>;
