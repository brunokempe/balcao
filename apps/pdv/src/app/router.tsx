import { createBrowserRouter } from 'react-router';
import { CheckoutPage } from '../features/checkout/CheckoutPage.tsx';
import { FiscalPage } from '../features/fiscal/FiscalPage.tsx';
import { IntegrationsPage } from '../features/integrations/IntegrationsPage.tsx';
import { LabelsPage } from '../features/products/LabelsPage.tsx';
import { ProductEditorPage } from '../features/products/ProductEditorPage.tsx';
import { ProductsPage } from '../features/products/ProductsPage.tsx';
import { SalesPage } from '../features/sales/SalesPage.tsx';
import { SignInPage } from '../features/session/SignInPage.tsx';
import { SignUpPage } from '../features/session/SignUpPage.tsx';
import { StockPage } from '../features/stock/StockPage.tsx';
import { TeamPage } from '../features/team/TeamPage.tsx';
import { NotFound } from '../shared/ui/QueryView.tsx';
import { AppShell } from './AppShell.tsx';

export const router = createBrowserRouter([
  { path: '/entrar', Component: SignInPage },
  { path: '/criar-conta', Component: SignUpPage },
  {
    Component: AppShell,
    children: [
      { index: true, Component: CheckoutPage },
      { path: 'vendas', Component: SalesPage },
      { path: 'pecas', Component: ProductsPage },
      { path: 'pecas/nova', Component: ProductEditorPage },
      { path: 'pecas/:id', Component: ProductEditorPage },
      { path: 'etiquetas/:id', Component: LabelsPage },
      { path: 'estoque', Component: StockPage },
      { path: 'equipe', Component: TeamPage },
      { path: 'nota-fiscal', Component: FiscalPage },
      { path: 'integracoes', Component: IntegrationsPage },
      { path: '*', Component: NotFound },
    ],
  },
]);
