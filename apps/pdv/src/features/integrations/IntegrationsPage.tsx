import {
  integrationKeyInput,
  type CreatedIntegrationKeyDto,
  type IntegrationKeyDto,
} from '@balcao/contracts';
import { Alert, Button, Card, EmptyState, Table, TextField } from '@balcao/ui-kit';
import { useState, type FormEvent } from 'react';
import { send, useApiMutation, useApiQuery } from '../../shared/api/queries.ts';
import { formatDateTime } from '../../shared/lib/format.ts';
import { useForm } from '../../shared/lib/use-form.ts';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { ConfirmButton } from '../../shared/ui/ConfirmButton.tsx';
import { QueryView } from '../../shared/ui/QueryView.tsx';
import styles from './integrations.module.css';

/** Chaves para a loja virtual (ou outro sistema) ler e baixar o estoque do Balcão. */
export function IntegrationsPage() {
  usePageTitle('Integrações');
  const [created, setCreated] = useState<CreatedIntegrationKeyDto | null>(null);
  const keys = useApiQuery<IntegrationKeyDto[]>('/integration-keys');
  const create = useApiMutation((name: string) =>
    send<CreatedIntegrationKeyDto>('/integration-keys', 'POST', { name }),
  );
  const revoke = useApiMutation((id: string) => send<void>(`/integration-keys/${id}`, 'DELETE'));
  const { values, set, errors, message, validate, showError } = useForm(integrationKeyInput, {
    name: '',
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const data = validate();
    if (!data) return;
    create.mutate(data.name, {
      onSuccess: (result) => {
        setCreated(result);
        set({ name: '' });
      },
      onError: showError,
    });
  }

  return (
    <div className={styles.page}>
      <h1>Integrações</h1>
      <p className={styles.note}>
        Ligue a loja virtual ao mesmo estoque do caixa: ela consulta o saldo e avisa cada venda, e o
        Balcão baixa as peças na hora.
      </p>

      <Card>
        <form className={styles.create} onSubmit={submit} noValidate>
          <TextField
            label="Nome da chave"
            placeholder="Loja virtual"
            value={values.name}
            error={errors.name}
            onChange={(event) => set({ name: event.target.value })}
          />
          <Button type="submit" loading={create.isPending}>
            Criar chave
          </Button>
        </form>
        {message && <Alert tone="danger">{message}</Alert>}
      </Card>

      {created && (
        <Alert tone="warning">
          <strong>Copie a chave agora: ela não aparece de novo.</strong>
          <code className={styles.secret}>{created.secret}</code>
          Guarde no servidor da loja virtual, como variável de ambiente. Não envie por e-mail nem
          por mensagem.
        </Alert>
      )}

      <QueryView query={keys}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title="Nenhuma chave criada" />
          ) : (
            <Table
              caption="Chaves de integração"
              rows={items}
              rowKey={({ id }) => id}
              columns={[
                { header: 'Nome', cell: ({ name }) => name },
                { header: 'Começo da chave', cell: ({ prefix }) => <code>{prefix}…</code> },
                { header: 'Criada', cell: ({ createdAt }) => formatDateTime(createdAt) },
                {
                  header: 'Último uso',
                  cell: ({ lastUsedAt }) => (lastUsedAt ? formatDateTime(lastUsedAt) : 'Nunca'),
                },
                {
                  header: 'Ações',
                  align: 'end',
                  cell: (key) => (
                    <ConfirmButton
                      label="Revogar"
                      question={`Revogar a chave "${key.name}"?`}
                      explanation="O sistema que usa esta chave para de conseguir ler e baixar o estoque na hora."
                      mutation={revoke}
                      input={key.id}
                    />
                  ),
                },
              ]}
            />
          )
        }
      </QueryView>

      <section className={styles.docs}>
        <h2>Para quem desenvolve a integração</h2>
        <p>
          Envie a chave no cabeçalho <code>Authorization: Bearer bal_…</code>. Cada venda é um
          movimento com uma chave única: reenviar o mesmo evento não baixa o estoque duas vezes.
        </p>
        <pre>{`GET  /api/integration/v1/stock?search=&page=1
POST /api/integration/v1/movements
{ "idempotencyKey": "pedido-123-item-1", "code": "SKU-OU-EAN", "change": -1 }
POST /api/integration/v1/products
{ "name": "Legging", "priceCents": 9990,
  "variants": [{ "sku": "LEG-P", "size": "P", "color": "Preto", "stock": 3 }] }`}</pre>
      </section>
    </div>
  );
}
