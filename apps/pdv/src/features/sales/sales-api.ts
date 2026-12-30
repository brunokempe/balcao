import type { PageOf, SaleDto, SaleInput, SaleSummaryDto } from '@balcao/contracts';
import { send, useApiMutation, useApiQuery } from '../../shared/api/queries.ts';

const rangeQuery = (range: { from: string; to: string }, page = 1) =>
  new URLSearchParams({ ...range, page: String(page) });

export const useSales = (range: { from: string; to: string }, page: number) =>
  useApiQuery<PageOf<SaleDto>>(`/sales?${rangeQuery(range, page)}`);

export const useSalesSummary = (range: { from: string; to: string }) =>
  useApiQuery<SaleSummaryDto>(`/sales/summary?${rangeQuery(range)}`);

export const useRegisterSale = () =>
  useApiMutation((input: SaleInput) => send<SaleDto>('/sales', 'POST', input));

export const useCancelSale = () =>
  useApiMutation((id: string) => send<SaleDto>(`/sales/${id}/cancel`, 'POST', {}));
