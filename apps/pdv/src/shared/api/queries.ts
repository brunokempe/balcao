import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, request, type RequestOptions } from './http.ts';

export const SESSION_KEY = ['session'];

export const useApiQuery = <T>(path: string | null) =>
  useQuery({
    queryKey: ['api', path],
    queryFn: () => request<T>(path ?? ''),
    enabled: path !== null,
    placeholderData: keepPreviousData,
  });

/** Toda alteração recarrega o que está na tela; se a sessão venceu, volta para o login. */
export function useApiMutation<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['api'] }),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) {
        void queryClient.invalidateQueries({ queryKey: SESSION_KEY });
      }
    },
  });
}

export const send = <Output>(path: string, method: RequestOptions['method'], body?: unknown) =>
  request<Output>(path, { method, ...(body !== undefined && { body }) });
