import type { DanfeDto, FiscalSettingsDto, FiscalSettingsInput, SaleDto } from '@balcao/contracts';
import { send, useApiMutation, useApiQuery } from '../../shared/api/queries.ts';

export const useFiscalSettings = () => useApiQuery<FiscalSettingsDto | null>('/fiscal/settings');

export const useSaveFiscalSettings = () =>
  useApiMutation((input: FiscalSettingsInput) =>
    send<FiscalSettingsDto>('/fiscal/settings', 'PUT', input),
  );

export const useDanfe = (saleId: string | null) =>
  useApiQuery<DanfeDto>(saleId ? `/sales/${saleId}/danfe` : null);

/** Emite de novo a NFC-e que não saiu na hora. */
export const useRetryNfce = () =>
  useApiMutation((saleId: string) => send<SaleDto>(`/sales/${saleId}/nfce`, 'POST'));

export const nfceXmlUrl = (saleId: string) => `/api/sales/${saleId}/nfce.xml`;
