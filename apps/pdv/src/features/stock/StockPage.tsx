import {
  ADJUSTMENT_KINDS,
  MOVEMENT_LABELS,
  type AdjustmentInput,
  type AdjustmentKind,
  type PageOf,
  type StockItemDto,
  type StockMovementDto,
} from '@balcao/contracts';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  OptionPicker,
  Pagination,
  Table,
  TextField,
  type TableColumn,
} from '@balcao/ui-kit';
import { useState, type FormEvent } from 'react';
import { send, useApiMutation, useApiQuery } from '../../shared/api/queries.ts';
import { formatDateTime, pluralize } from '../../shared/lib/format.ts';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { QueryView } from '../../shared/ui/QueryView.tsx';
import styles from './stock.module.css';

const LOW_STOCK = 3;
const HELP: Record<AdjustmentKind, string> = {
  restock: 'Peças que chegaram. A quantidade é somada ao estoque.',
  loss: 'Defeito, troca ou extravio. A quantidade sai do estoque.',
  count: 'Você contou as peças. O estoque passa a ser o número informado.',
};

interface Line {
  item: StockItemDto;
  quantity: number;
}

const after = (kind: AdjustmentKind, { item, quantity }: Line) =>
  kind === 'restock' ? item.stock + quantity : kind === 'count' ? quantity : item.stock - quantity;

/** Entrada de mercadoria, perdas e contagens. As vendas do caixa baixam o estoque sozinhas. */
export function StockPage() {
  usePageTitle('Estoque');
  const [kind, setKind] = useState<AdjustmentKind>('restock');
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [lines, setLines] = useState<ReadonlyMap<string, Line>>(new Map());
  const [note, setNote] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const register = useApiMutation((input: AdjustmentInput) =>
    send<StockMovementDto[]>('/stock/movements', 'POST', input),
  );
  const stock = useApiQuery<PageOf<StockItemDto>>(
    `/stock?${new URLSearchParams({ search, page: String(page), ...(lowOnly && { lowOnly: 'true' }) })}`,
  );

  function setQuantity(item: StockItemDto, value: string) {
    setDone(null);
    setLines((current) => {
      const next = new Map(current);
      const quantity = Number.parseInt(value, 10);
      if (Number.isNaN(quantity) || quantity < 0) next.delete(item.variantId);
      else next.set(item.variantId, { item, quantity: Math.min(quantity, 99_999) });
      return next;
    });
  }

  const pending = [...lines.values()];
  const tooMuch = (line: Line) => kind === 'loss' && line.quantity > line.item.stock;
  const blocked = pending.some(
    (line) => tooMuch(line) || (kind !== 'count' && line.quantity === 0),
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (blocked || pending.length === 0) return;
    register.mutate(
      {
        kind,
        note,
        items: pending.map(({ item, quantity }) => ({ variantId: item.variantId, quantity })),
      },
      {
        onSuccess: () => {
          setDone(
            `${MOVEMENT_LABELS[kind]}: ${pluralize(pending.length, 'variação', 'variações')} registradas.`,
          );
          setLines(new Map());
          setNote('');
        },
      },
    );
  }

  const columns: TableColumn<StockItemDto>[] = [
    { header: 'Peça', cell: ({ productName }) => productName },
    { header: 'Variação', cell: ({ size, color }) => `${size} · ${color}` },
    { header: 'SKU', cell: ({ sku }) => <code>{sku}</code> },
    {
      header: 'Em estoque',
      align: 'end',
      cell: ({ stock: quantity }) =>
        quantity === 0 ? (
          <Badge tone="danger">Esgotado</Badge>
        ) : quantity <= LOW_STOCK ? (
          <Badge tone="warning">{quantity}</Badge>
        ) : (
          quantity
        ),
    },
    {
      header: 'Quantidade',
      align: 'end',
      cell: (item) => (
        <input
          type="number"
          inputMode="numeric"
          min={0}
          className={styles.quantity}
          aria-label={`Quantidade de ${item.productName} ${item.size} ${item.color}`}
          value={lines.get(item.variantId)?.quantity ?? ''}
          onChange={(event) => setQuantity(item, event.target.value)}
        />
      ),
    },
  ];

  return (
    <div className={styles.page}>
      <h1>Estoque</h1>
      <OptionPicker
        legend="O que você quer registrar?"
        options={ADJUSTMENT_KINDS.map((value) => ({ value, label: MOVEMENT_LABELS[value] }))}
        value={kind}
        onChange={(value) => setKind(value as AdjustmentKind)}
      />
      <p className={styles.note}>{HELP[kind]}</p>
      {done && <Alert tone="success">{done}</Alert>}
      <div className={styles.filters}>
        <TextField
          label="Buscar por nome, cor ou código"
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
        />
        <Checkbox
          label={`Só estoque baixo (até ${LOW_STOCK})`}
          checked={lowOnly}
          onChange={(event) => {
            setLowOnly(event.target.checked);
            setPage(1);
          }}
        />
      </div>
      <QueryView query={stock}>
        {({ items, total, pageSize }) =>
          items.length === 0 ? (
            <EmptyState title="Nenhuma variação encontrada" />
          ) : (
            <>
              <Table
                caption="Estoque"
                columns={columns}
                rows={items}
                rowKey={({ variantId }) => variantId}
              />
              <Pagination page={page} pageCount={Math.ceil(total / pageSize)} onChange={setPage} />
            </>
          )
        }
      </QueryView>

      {pending.length > 0 && (
        <Card className={styles.batch}>
          <form onSubmit={submit} noValidate className={styles.batchForm}>
            <strong>
              {MOVEMENT_LABELS[kind]}: {pluralize(pending.length, 'variação', 'variações')}
            </strong>
            <ul>
              {pending.map((line) => (
                <li key={line.item.variantId}>
                  <span>
                    {line.item.productName} · {line.item.size} · {line.item.color}
                    {tooMuch(line) && (
                      <span className={styles.error}> Há só {line.item.stock}.</span>
                    )}
                  </span>
                  <span>
                    {line.item.stock} → <strong>{Math.max(after(kind, line), 0)}</strong>
                  </span>
                </li>
              ))}
            </ul>
            <div className={styles.batchFooter}>
              <TextField
                label="Observação (opcional)"
                placeholder="Nota do fornecedor, motivo da perda…"
                maxLength={200}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
              <Button type="submit" loading={register.isPending} disabled={blocked}>
                Registrar
              </Button>
            </div>
            {register.error && <Alert tone="danger">{register.error.message}</Alert>}
          </form>
        </Card>
      )}

      <History />
    </div>
  );
}

const signed = (change: number) => (change > 0 ? `+${change}` : String(change));

function History() {
  const [page, setPage] = useState(1);
  const columns: TableColumn<StockMovementDto>[] = [
    { header: 'Quando', cell: ({ createdAt }) => formatDateTime(createdAt) },
    {
      header: 'Peça',
      cell: ({ productName, size, color }) => `${productName} · ${size} · ${color}`,
    },
    { header: 'Movimento', cell: ({ kind }) => MOVEMENT_LABELS[kind] },
    { header: 'Mudança', align: 'end', cell: ({ change }) => <strong>{signed(change)}</strong> },
    { header: 'Ficou', align: 'end', cell: ({ stockAfter }) => stockAfter },
    { header: 'Por', cell: ({ author }) => author },
    { header: 'Referência', cell: ({ reference }) => reference || '—' },
  ];
  return (
    <section className={styles.page}>
      <h2>Histórico</h2>
      <QueryView query={useApiQuery<PageOf<StockMovementDto>>(`/stock/movements?page=${page}`)}>
        {({ items, total, pageSize }) =>
          items.length === 0 ? (
            <EmptyState title="Nenhum movimento ainda" />
          ) : (
            <>
              <Table
                caption="Histórico do estoque"
                columns={columns}
                rows={items}
                rowKey={({ id }) => id}
              />
              <Pagination page={page} pageCount={Math.ceil(total / pageSize)} onChange={setPage} />
            </>
          )
        }
      </QueryView>
    </section>
  );
}
