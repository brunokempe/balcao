import { cashierInput, type CashierInput, type TeamMemberDto } from '@balcao/contracts';
import { Alert, Badge, Button, Card, Table, TextField } from '@balcao/ui-kit';
import type { FormEvent } from 'react';
import { send, useApiMutation, useApiQuery } from '../../shared/api/queries.ts';
import { useForm } from '../../shared/lib/use-form.ts';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { ConfirmButton } from '../../shared/ui/ConfirmButton.tsx';
import { QueryView } from '../../shared/ui/QueryView.tsx';
import styles from './team.module.css';

const EMPTY: CashierInput = { name: '', email: '', password: '' };

/** Pessoas do caixa: vendem e ajustam estoque, mas não cancelam vendas nem mudam cadastros. */
export function TeamPage() {
  usePageTitle('Equipe');
  const team = useApiQuery<TeamMemberDto[]>('/team');
  const add = useApiMutation((input: CashierInput) => send<TeamMemberDto>('/team', 'POST', input));
  const remove = useApiMutation((id: string) => send<void>(`/team/${id}`, 'DELETE'));
  const { values, set, errors, message, validate, showError } = useForm(cashierInput, EMPTY);

  function submit(event: FormEvent) {
    event.preventDefault();
    const data = validate();
    if (data) add.mutate(data, { onSuccess: () => set(EMPTY), onError: showError });
  }

  return (
    <div className={styles.page}>
      <h1>Equipe</h1>
      <p className={styles.note}>
        Quem trabalha no caixa entra com o próprio e-mail. Cada venda mostra quem atendeu. Cancelar
        vendas, cadastrar peças e criar chaves de integração continua só com você.
      </p>
      <Card>
        <form className={styles.form} onSubmit={submit} noValidate>
          <TextField
            label="Nome"
            value={values.name}
            error={errors.name}
            onChange={(event) => set({ name: event.target.value })}
          />
          <TextField
            label="E-mail"
            type="email"
            value={values.email}
            error={errors.email}
            onChange={(event) => set({ email: event.target.value })}
          />
          <TextField
            label="Senha inicial"
            type="password"
            autoComplete="new-password"
            hint="Entregue pessoalmente. Ao menos 10 caracteres."
            value={values.password}
            error={errors.password}
            onChange={(event) => set({ password: event.target.value })}
          />
          <Button type="submit" loading={add.isPending}>
            Adicionar
          </Button>
        </form>
        {message && <Alert tone="danger">{message}</Alert>}
      </Card>
      <QueryView query={team}>
        {(members) => (
          <Table
            caption="Equipe"
            rows={members}
            rowKey={({ id }) => id}
            columns={[
              { header: 'Nome', cell: ({ name }) => name },
              { header: 'E-mail', cell: ({ email }) => email },
              {
                header: 'Papel',
                cell: ({ role }) =>
                  role === 'owner' ? <Badge tone="accent">Dono</Badge> : <Badge>Caixa</Badge>,
              },
              {
                header: 'Ações',
                align: 'end',
                cell: (member) =>
                  member.role === 'cashier' && (
                    <ConfirmButton
                      label="Remover"
                      question={`Remover ${member.name}?`}
                      explanation="A pessoa sai do caixa na hora. As vendas que ela fez continuam no histórico."
                      mutation={remove}
                      input={member.id}
                    />
                  ),
              },
            ]}
          />
        )}
      </QueryView>
    </div>
  );
}
