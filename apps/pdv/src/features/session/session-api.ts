import type { OperatorDto, SignInInput, SignUpInput } from '@balcao/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, request } from '../../shared/api/http.ts';
import { SESSION_KEY } from '../../shared/api/queries.ts';

const OPERATOR_KEY = 'balcao:operador';

/** Sem internet, vale o último acesso confirmado neste aparelho: o caixa não pode parar. */
async function fetchSession(): Promise<OperatorDto> {
  try {
    const operator = await request<OperatorDto>('/auth/session');
    localStorage.setItem(OPERATOR_KEY, JSON.stringify(operator));
    return operator;
  } catch (error) {
    const saved = localStorage.getItem(OPERATOR_KEY);
    if (error instanceof ApiError && error.status === 0 && saved) {
      return JSON.parse(saved) as OperatorDto;
    }
    if (error instanceof ApiError && error.status === 401) localStorage.removeItem(OPERATOR_KEY);
    throw error;
  }
}

export const useSession = () =>
  useQuery({ queryKey: SESSION_KEY, queryFn: fetchSession, staleTime: 60_000, retry: false });

function useSessionMutation<Input>(path: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Input) => request<OperatorDto>(path, { method: 'POST', body }),
    onSuccess: (operator) => {
      queryClient.removeQueries({ queryKey: ['api'] });
      queryClient.setQueryData(SESSION_KEY, operator);
    },
  });
}

export const useSignIn = () => useSessionMutation<SignInInput>('/auth/session');
export const useSignUp = () => useSessionMutation<SignUpInput>('/auth/signup');

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => {
      localStorage.removeItem(OPERATOR_KEY);
      return request<void>('/auth/session', { method: 'DELETE' });
    },
    onSettled: () => queryClient.resetQueries(),
  });
}
