import type { OperatorDto } from '@balcao/contracts';
import { Alert, Button, Logo, Spinner } from '@balcao/ui-kit';
import { useEffect } from 'react';
import { Link, Navigate, NavLink, Outlet } from 'react-router';
import { useSession, useSignOut } from '../features/session/session-api.ts';
import { ApiError } from '../shared/api/http.ts';
import { pluralize } from '../shared/lib/format.ts';
import { refreshCatalog } from '../shared/offline/catalog-cache.ts';
import { discardSale, useOutbox } from '../shared/offline/outbox.ts';
import { QueryView } from '../shared/ui/QueryView.tsx';
import styles from './app.module.css';

const SECTIONS = [
  { to: '/', label: 'Caixa', ownerOnly: false },
  { to: '/vendas', label: 'Vendas do dia', ownerOnly: false },
  { to: '/pecas', label: 'Peças', ownerOnly: false },
  { to: '/estoque', label: 'Estoque', ownerOnly: false },
  { to: '/equipe', label: 'Equipe', ownerOnly: true },
  { to: '/nota-fiscal', label: 'Nota fiscal', ownerOnly: true },
  { to: '/integracoes', label: 'Integrações', ownerOnly: true },
];

export function AppShell() {
  const session = useSession();
  if (session.error instanceof ApiError && session.error.status === 401) {
    return <Navigate to="/entrar" replace />;
  }
  if (session.isPending) return <Spinner />;
  return (
    <QueryView query={session}>
      {(operator) => (
        <div className={styles.shell}>
          <header className={styles.bar} data-noprint>
            <Link to="/" className={styles.logo}>
              <Logo title="Balcão, caixa" />
            </Link>
            <nav aria-label="Seções" className={styles.nav}>
              {SECTIONS.filter(({ ownerOnly }) => !ownerOnly || operator.role === 'owner').map(
                ({ to, label }) => (
                  <NavLink key={to} to={to} end={to === '/'}>
                    {label}
                  </NavLink>
                ),
              )}
            </nav>
            <SessionMenu storeName={operator.storeName} name={operator.name} />
          </header>
          <main className={styles.content}>
            <OfflineStatus operator={operator} />
            <Outlet />
          </main>
        </div>
      )}
    </QueryView>
  );
}

const CATALOG_REFRESH_MS = 5 * 60_000;

/** Mantém o catálogo deste aparelho atualizado e mostra as vendas que esperam a internet. */
function OfflineStatus({ operator }: { operator: OperatorDto }) {
  const { pending, failed, syncing } = useOutbox(operator.storeId);

  useEffect(() => {
    const refresh = () => void refreshCatalog(operator.storeId).catch(() => {});
    refresh();
    const timer = window.setInterval(refresh, CATALOG_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [operator.storeId]);

  return (
    <>
      {pending.length > 0 && (
        <Alert tone="warning">
          {syncing ? 'Enviando' : 'Sem conexão com o servidor:'}{' '}
          {pluralize(pending.length, 'venda guardada', 'vendas guardadas')} neste aparelho. Elas vão
          sozinhas quando a internet voltar; não limpe os dados do navegador.
        </Alert>
      )}
      {failed.map(({ input, error }) => (
        <Alert key={input.clientId} tone="danger">
          Uma venda feita sem internet foi recusada: {error}{' '}
          {operator.role === 'owner' && (
            <Button size="sm" variant="secondary" onClick={() => discardSale(input.clientId)}>
              Descartar
            </Button>
          )}
        </Alert>
      ))}
    </>
  );
}

function SessionMenu({ storeName, name }: { storeName: string; name: string }) {
  const signOut = useSignOut();
  return (
    <div className={styles.session}>
      <span>
        <strong>{storeName}</strong>
        <br />
        {name}
      </span>
      <Button
        variant="ghost"
        size="sm"
        loading={signOut.isPending}
        onClick={() => signOut.mutate()}
      >
        Sair
      </Button>
    </div>
  );
}
