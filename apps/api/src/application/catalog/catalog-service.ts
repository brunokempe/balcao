import { inStoreBarcode, normalizeBarcode } from '../../domain/barcode.ts';
import { assertValidProduct, type Product, type Variant } from '../../domain/catalog.ts';
import { notFound } from '../../domain/errors.ts';
import type { ItemTaxes } from '../../domain/fiscal/nfce.ts';
import type { Clock, TokenGenerator } from '../ports/gateways.ts';
import type { CatalogRepository, PageRequest } from '../ports/repositories.ts';

export interface VariantCommand {
  id?: string | undefined;
  sku: string;
  /** Vazio: o Balcão gera um código interno para imprimir na etiqueta. */
  barcode: string;
  size: string;
  color: string;
  /** Estoque inicial; em variações que já existem, o valor atual é mantido. */
  stock: number;
}

export interface ProductCommand {
  name: string;
  priceCents: number;
  active: boolean;
  taxes?: ItemTaxes | null | undefined;
  variants: VariantCommand[];
}

interface Dependencies {
  catalog: CatalogRepository;
  tokens: TokenGenerator;
  clock: Clock;
}

export function makeCatalogService({ catalog, tokens, clock }: Dependencies) {
  async function getById(storeId: string, id: string): Promise<Product> {
    const product = await catalog.findById(storeId, id);
    if (!product) throw notFound('Peça');
    return product;
  }

  async function persist(
    identity: Pick<Product, 'id' | 'storeId' | 'createdAt'>,
    command: ProductCommand,
    current: Variant[],
  ): Promise<Product> {
    const knownIds = new Set(current.map(({ id }) => id));
    const missingCodes = command.variants.filter(({ barcode }) => !barcode.trim()).length;
    const sequence = missingCodes
      ? await catalog.reserveBarcodeSequence(identity.storeId, missingCodes)
      : [];
    const draft = {
      ...identity,
      name: command.name,
      priceCents: command.priceCents,
      active: command.active,
      taxes: command.taxes ?? null,
      variants: command.variants.map((variant) => ({
        ...variant,
        id: variant.id && knownIds.has(variant.id) ? variant.id : tokens.id(),
        barcode: variant.barcode.trim()
          ? normalizeBarcode(variant.barcode)
          : inStoreBarcode(sequence.shift() ?? 0),
      })),
    };
    assertValidProduct(draft);
    await catalog.save(draft);
    return getById(identity.storeId, identity.id);
  }

  return {
    getById,
    search: (storeId: string, filter: { search?: string | undefined } & PageRequest) =>
      catalog.search({ storeId, ...filter }),
    create: (storeId: string, command: ProductCommand) =>
      persist({ id: tokens.id(), storeId, createdAt: clock().toISOString() }, command, []),
    async update(storeId: string, id: string, command: ProductCommand) {
      const current = await getById(storeId, id);
      return persist({ id, storeId, createdAt: current.createdAt }, command, current.variants);
    },
    /**
     * Peça criada em outro sistema. Só acrescenta os SKUs que faltam: preço, estoque e dados
     * fiscais do que já existe continuam sendo os do Balcão. Repetir o envio não muda nada.
     */
    async register(
      storeId: string,
      command: Pick<ProductCommand, 'name' | 'priceCents' | 'variants'>,
    ): Promise<{ created: number }> {
      const found = await catalog.findBySkus(
        storeId,
        command.variants.map(({ sku }) => sku),
      );
      const known = new Set(found.map(({ variant }) => variant.sku.toLowerCase()));
      const missing = command.variants.filter(({ sku }) => !known.has(sku.toLowerCase()));
      if (missing.length === 0) return { created: 0 };

      const product = found[0]?.product;
      if (product) {
        const variants = [...product.variants, ...missing];
        await persist(product, { ...product, variants }, product.variants);
      } else {
        await persist(
          { id: tokens.id(), storeId, createdAt: clock().toISOString() },
          { ...command, active: true },
          [],
        );
      }
      return { created: missing.length };
    },
    async delete(storeId: string, id: string) {
      if (!(await catalog.delete(storeId, id))) throw notFound('Peça');
    },
    /** O que o leitor bipou: código de barras ou SKU digitado. */
    async findByCode(storeId: string, code: string) {
      const found = await catalog.findByCode(storeId, normalizeBarcode(code));
      if (!found) throw notFound(`Código ${code}`);
      return found;
    },
  };
}

export type CatalogService = ReturnType<typeof makeCatalogService>;
