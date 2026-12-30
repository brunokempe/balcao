import type { ProductDto } from '@balcao/contracts';
import {
  Badge,
  buttonClassName,
  EmptyState,
  formatMoney,
  Pagination,
  Table,
  TextField,
  type TableColumn,
} from '@balcao/ui-kit';
import { useState } from 'react';
import { Link } from 'react-router';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { QueryView } from '../../shared/ui/QueryView.tsx';
import { useSession } from '../session/session-api.ts';
import { useProducts } from './products-api.ts';
import styles from './products.module.css';

const COLUMNS: TableColumn<ProductDto>[] = [
  { header: 'Peça', cell: ({ id, name }) => <Link to={`/pecas/${id}`}>{name}</Link> },
  { header: 'Variações', align: 'end', cell: ({ variants }) => variants.length },
  {
    header: 'Estoque',
    align: 'end',
    cell: ({ variants }) => variants.reduce((total, { stock }) => total + stock, 0),
  },
  { header: 'Preço', align: 'end', cell: ({ priceCents }) => formatMoney(priceCents) },
  {
    header: 'Situação',
    cell: ({ active }) => (active ? <Badge tone="success">À venda</Badge> : <Badge>Pausada</Badge>),
  },
  { header: 'Etiquetas', cell: ({ id }) => <Link to={`/etiquetas/${id}`}>Imprimir</Link> },
];

export function ProductsPage() {
  usePageTitle('Peças');
  const { data: operator } = useSession();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>Peças</h1>
        {operator?.role === 'owner' && (
          <Link to="/pecas/nova" className={buttonClassName()}>
            Cadastrar peça
          </Link>
        )}
      </header>
      <TextField
        label="Buscar por nome, cor ou SKU"
        type="search"
        value={search}
        maxLength={80}
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(1);
        }}
      />
      <QueryView query={useProducts(search, page)}>
        {({ items, total, pageSize }) =>
          items.length === 0 ? (
            <EmptyState
              title={search ? 'Nenhuma peça encontrada' : 'Cadastre a primeira peça'}
              description="Cada tamanho e cor ganha um código de barras para imprimir na etiqueta."
            />
          ) : (
            <>
              <Table caption="Peças" columns={COLUMNS} rows={items} rowKey={({ id }) => id} />
              <Pagination page={page} pageCount={Math.ceil(total / pageSize)} onChange={setPage} />
            </>
          )
        }
      </QueryView>
    </div>
  );
}
