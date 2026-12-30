import { normalizeBarcode } from '../../domain/barcode.ts';
import {
  externalChange,
  LOW_STOCK_THRESHOLD,
  manualChange,
  type ManualMovementKind,
  type StockMovementKind,
} from '../../domain/stock.ts';
import type { Logger, Clock, TokenGenerator } from '../ports/gateways.ts';
import type { PageRequest, StockRepository } from '../ports/repositories.ts';

export interface AdjustmentCommand {
  kind: ManualMovementKind;
  note: string;
  items: { variantId: string; quantity: number }[];
}

export interface ExternalMovementCommand {
  idempotencyKey: string;
  /** SKU ou código de barras: o que a outra ponta tiver. */
  code: string;
  change: number;
}

interface Dependencies {
  stock: StockRepository;
  tokens: TokenGenerator;
  clock: Clock;
  logger: Logger;
}

export function makeStockService({ stock, tokens, clock, logger }: Dependencies) {
  return {
    list: (
      storeId: string,
      filter: { search?: string | undefined; lowOnly?: boolean | undefined } & PageRequest,
    ) => stock.list({ storeId, ...filter, lowStockThreshold: LOW_STOCK_THRESHOLD }),

    history: (
      storeId: string,
      filter: { variantId?: string | undefined; kinds?: StockMovementKind[] } & PageRequest,
    ) => stock.listMovements({ storeId, ...filter }),

    /** Entrada de mercadoria, perda ou contagem. Tudo ou nada. */
    adjust: (storeId: string, author: string, { kind, note, items }: AdjustmentCommand) =>
      stock.apply(
        {
          storeId,
          kind,
          reference: note,
          author,
          createdAt: clock().toISOString(),
          items: items.map((item) => ({ ...item, movementId: tokens.id() })),
        },
        (item, quantity) => manualChange(kind, quantity, item),
      ),

    /** Venda, cancelamento ou ajuste feito em outro sistema, como a loja virtual. */
    async applyExternal(storeId: string, source: string, command: ExternalMovementCommand) {
      const result = await stock.applyExternal(
        {
          storeId,
          idempotencyKey: command.idempotencyKey,
          code: normalizeBarcode(command.code),
          change: command.change,
          author: source,
          movementId: tokens.id(),
          createdAt: clock().toISOString(),
        },
        (item) => externalChange(command.change, item),
      );
      if (result.shortfall !== 0 && !result.replayed) {
        logger.warn(
          { storeId, code: command.code, shortfall: result.shortfall },
          'Venda externa maior que o estoque: alguém precisa repor ou avisar o cliente',
        );
      }
      return result;
    },
  };
}

export type StockService = ReturnType<typeof makeStockService>;
