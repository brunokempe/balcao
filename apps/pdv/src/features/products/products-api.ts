import type { PageOf, ProductDto, ProductInput, ScannedItemDto } from '@balcao/contracts';
import { request } from '../../shared/api/http.ts';
import { send, useApiMutation, useApiQuery } from '../../shared/api/queries.ts';

export const useProducts = (search: string, page: number) =>
  useApiQuery<PageOf<ProductDto>>(
    `/products?${new URLSearchParams({ search, page: String(page) })}`,
  );

export const useProduct = (id: string | null) =>
  useApiQuery<ProductDto>(id ? `/products/${id}` : null);

export const useSaveProduct = () =>
  useApiMutation(({ id, data }: { id?: string | undefined; data: ProductInput }) =>
    send<ProductDto>(id ? `/products/${id}` : '/products', id ? 'PUT' : 'POST', data),
  );

export const useDeleteProduct = () =>
  useApiMutation((id: string) => send<void>(`/products/${id}`, 'DELETE'));

/** O que o leitor de código de barras bipou. */
export const lookupCode = (code: string) =>
  request<ScannedItemDto>(`/codes/${encodeURIComponent(code)}`);
