import type { ProductDto, ScannedItemDto } from '@balcao/contracts';
import { request } from '../api/http.ts';

const STORAGE_KEY = 'balcao:catalogo';

interface Snapshot {
  storeId: string;
  savedAt: string;
  products: ProductDto[];
}

/** Guarda as peças à venda neste aparelho, para o leitor continuar funcionando sem internet. */
export async function refreshCatalog(storeId: string): Promise<void> {
  const products = await request<ProductDto[]>('/catalog');
  const snapshot: Snapshot = { storeId, savedAt: new Date().toISOString(), products };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Sem espaço no navegador: o caixa segue funcionando, só não acha peças sem internet.
  }
}

function readSnapshot(storeId: string): Snapshot | null {
  try {
    const snapshot = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Snapshot | null;
    // Outra loja entrou neste aparelho: o catálogo guardado não vale para ela.
    return snapshot?.storeId === storeId ? snapshot : null;
  } catch {
    return null;
  }
}

/** Mesmo critério da API: primeiro o código de barras, depois o SKU. */
export function findOffline(storeId: string, rawCode: string): ScannedItemDto | null {
  const code = rawCode.replace(/\s+/g, '').toUpperCase();
  const products = readSnapshot(storeId)?.products ?? [];
  for (const match of [
    (barcode: string) => barcode === code,
    (_barcode: string, sku: string) => sku.toUpperCase() === code,
  ]) {
    for (const product of products) {
      const variant = product.variants.find(({ barcode, sku }) => match(barcode, sku));
      if (variant) return { product, variant };
    }
  }
  return null;
}

export const catalogSavedAt = (storeId: string) => readSnapshot(storeId)?.savedAt ?? null;
