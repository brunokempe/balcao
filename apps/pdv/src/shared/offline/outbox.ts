import type { SaleInput } from '@balcao/contracts';
import { useEffect, useSyncExternalStore } from 'react';
import { ApiError, request } from '../api/http.ts';

/**
 * Vendas feitas sem internet esperam aqui e vão para o servidor quando a conexão volta.
 * Cada uma tem o `clientId` da venda: reenviar nunca cria venda repetida.
 */

export interface PendingSale {
  storeId: string;
  input: SaleInput;
  /** Recusada pelo servidor (não por falta de internet): precisa de alguém olhar. */
  error: string | null;
}

const STORAGE_KEY = 'balcao:vendas-pendentes';
const RETRY_MS = 30_000;
const listeners = new Set<() => void>();
let syncing = false;
let cache: PendingSale[] | null = null;

function read(): PendingSale[] {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as PendingSale[];
  } catch {
    cache = [];
  }
  return cache;
}

function write(sales: PendingSale[]) {
  cache = sales;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sales));
  listeners.forEach((listener) => listener());
}

export function queueSale(storeId: string, input: SaleInput) {
  write([...read(), { storeId, input, error: null }]);
}

export function discardSale(clientId: string) {
  write(read().filter(({ input }) => input.clientId !== clientId));
}

/** Envia na ordem em que foram feitas; para na primeira falta de internet. */
export async function syncOutbox(storeId: string): Promise<void> {
  if (syncing) return;
  syncing = true;
  listeners.forEach((listener) => listener());
  try {
    for (const sale of read().filter((item) => item.storeId === storeId && !item.error)) {
      try {
        await request('/sales', { method: 'POST', body: sale.input });
        write(read().filter(({ input }) => input.clientId !== sale.input.clientId));
      } catch (error) {
        const retryLater =
          !(error instanceof ApiError) || error.status === 0 || error.status >= 500;
        if (retryLater || error.status === 401) return;
        write(
          read().map((item) =>
            item.input.clientId === sale.input.clientId ? { ...item, error: error.message } : item,
          ),
        );
      }
    }
  } finally {
    syncing = false;
    listeners.forEach((listener) => listener());
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

let snapshot = { sales: read(), syncing };
function getSnapshot() {
  const sales = read();
  if (snapshot.sales !== sales || snapshot.syncing !== syncing) snapshot = { sales, syncing };
  return snapshot;
}

/** Fila desta loja, e um envio automático ao voltar a internet e a cada 30 segundos. */
export function useOutbox(storeId: string) {
  const state = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    const sync = () => void syncOutbox(storeId);
    sync();
    window.addEventListener('online', sync);
    const timer = window.setInterval(sync, RETRY_MS);
    return () => {
      window.removeEventListener('online', sync);
      window.clearInterval(timer);
    };
  }, [storeId]);
  const mine = state.sales.filter((sale) => sale.storeId === storeId);
  return {
    pending: mine.filter(({ error }) => !error),
    failed: mine.filter(({ error }) => error),
    syncing: state.syncing,
  };
}
