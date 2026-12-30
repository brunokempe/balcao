import {
  NFCE_STATUS_LABELS,
  PAYMENT_LABELS,
  PAYMENT_METHODS,
  type NfceStatus,
  type SaleDto,
} from '@balcao/contracts';
import {
  Alert,
  Badge,
  Button,
  buttonClassName,
  Card,
  Dialog,
  EmptyState,
  formatMoney,
  Pagination,
  Table,
  TextField,
  type TableColumn,
} from '@balcao/ui-kit';
import { useState } from 'react';
import { dayRange, formatTime, pluralize, todayInput } from '../../shared/lib/format.ts';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { ConfirmButton } from '../../shared/ui/ConfirmButton.tsx';
import { QueryView } from '../../shared/ui/QueryView.tsx';
import { useSession } from '../session/session-api.ts';
import { nfceXmlUrl, useRetryNfce } from '../fiscal/fiscal-api.ts';
import { SaleDocument } from './SaleDocument.tsx';

const NFCE_TONES: Record<NfceStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  authorized: 'success',
  contingency: 'warning',
  rejected: 'danger',
  canceled: 'neutral',
};
import { useCancelSale, useSales, useSalesSummary } from './sales-api.ts';
import styles from './sales.module.css';

/** Vendas e fechamento do dia: quanto entrou em cada forma de pagamento. */
export function SalesPage() {
  usePageTitle('Vendas do dia');
  const [day, setDay] = useState(todayInput);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<SaleDto | null>(null);
  const range = dayRange(day);

  const columns: TableColumn<SaleDto>[] = [
    { header: 'Venda', cell: ({ number }) => <strong>{number}</strong> },
    { header: 'Hora', cell: ({ createdAt }) => formatTime(createdAt) },
    {
      header: 'Peças',
      cell: ({ items }) => items.reduce((total, { quantity }) => total + quantity, 0),
    },
    { header: 'Pagamento', cell: ({ payment }) => PAYMENT_LABELS[payment.method] },
    { header: 'Atendimento', cell: ({ operator }) => operator.name },
    { header: 'Total', align: 'end', cell: ({ totalCents }) => formatMoney(totalCents) },
    {
      header: 'Situação',
      cell: ({ status, offline, items, nfce }) => (
        <span className={styles.badges}>
          {status === 'completed' ? (
            <Badge tone="success">Concluída</Badge>
          ) : (
            <Badge>Cancelada</Badge>
          )}
          {offline && <Badge>Sem internet</Badge>}
          {nfce && <Badge tone={NFCE_TONES[nfce.status]}>{NFCE_STATUS_LABELS[nfce.status]}</Badge>}
          {items.some(({ missing }) => missing > 0) && (
            <Badge tone="warning">Faltou peça: confira o estoque</Badge>
          )}
        </span>
      ),
    },
    {
      header: 'Detalhes',
      align: 'end',
      cell: (sale) => (
        <Button size="sm" variant="secondary" onClick={() => setOpen(sale)}>
          Ver
        </Button>
      ),
    },
  ];

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <h1>Vendas</h1>
        <TextField
          label="Dia"
          type="date"
          value={day}
          max={todayInput()}
          onChange={(event) => {
            if (event.target.value) setDay(event.target.value);
            setPage(1);
          }}
        />
      </header>

      <QueryView query={useSalesSummary(range)}>
        {(summary) => (
          <div className={styles.summary}>
            <Card>
              <span>Total do dia</span>
              <strong>{formatMoney(summary.totalCents)}</strong>
              <span>
                {pluralize(summary.salesCount, 'venda', 'vendas')} ·{' '}
                {pluralize(summary.itemsCount, 'peça', 'peças')}
              </span>
            </Card>
            {PAYMENT_METHODS.map((method) => (
              <Card key={method}>
                <span>{PAYMENT_LABELS[method]}</span>
                <strong>{formatMoney(summary.byMethod[method])}</strong>
              </Card>
            ))}
            {summary.canceledCount > 0 && (
              <Card>
                <span>Canceladas</span>
                <strong>{summary.canceledCount}</strong>
              </Card>
            )}
          </div>
        )}
      </QueryView>

      <QueryView query={useSales(range, page)}>
        {({ items, total, pageSize }) =>
          items.length === 0 ? (
            <EmptyState title="Nenhuma venda neste dia" />
          ) : (
            <>
              <Table
                caption="Vendas do dia"
                columns={columns}
                rows={items}
                rowKey={({ id }) => id}
              />
              <Pagination page={page} pageCount={Math.ceil(total / pageSize)} onChange={setPage} />
            </>
          )
        }
      </QueryView>

      <Dialog
        open={open !== null}
        title={open ? `Venda ${open.number}` : ''}
        onClose={() => setOpen(null)}
      >
        {open && <SaleDetails sale={open} onClose={() => setOpen(null)} />}
      </Dialog>
    </div>
  );
}

function SaleDetails({ sale, onClose }: { sale: SaleDto; onClose: () => void }) {
  const { data: operator } = useSession();
  const cancel = useCancelSale();
  const retry = useRetryNfce();
  const [current, setCurrent] = useState(sale);
  const canIssue =
    current.status === 'completed' && (!current.nfce || current.nfce.status === 'rejected');
  return (
    <div className={styles.page}>
      <SaleDocument sale={current} storeName={operator?.storeName ?? ''} />
      {retry.error && <Alert tone="danger">{retry.error.message}</Alert>}
      {sale.cancelReason && <p>Cancelamento: {sale.cancelReason}</p>}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={() => window.print()}>
          Imprimir
        </Button>
        {canIssue && (
          <Button
            variant="secondary"
            loading={retry.isPending}
            onClick={() => retry.mutate(current.id, { onSuccess: setCurrent })}
          >
            Emitir NFC-e
          </Button>
        )}
        {current.nfce && operator?.role === 'owner' && (
          <a
            className={buttonClassName({ variant: 'ghost' })}
            href={nfceXmlUrl(current.id)}
            download
          >
            Baixar XML
          </a>
        )}
        {sale.status === 'completed' && operator?.role === 'owner' && (
          <ConfirmButton
            label="Cancelar venda"
            question={`Cancelar a venda ${sale.number}?`}
            explanation="As peças voltam para o estoque. Se a cliente pagou, devolva o valor pela maquininha ou em dinheiro."
            mutation={cancel}
            input={sale.id}
            onDone={onClose}
          />
        )}
      </div>
    </div>
  );
}
