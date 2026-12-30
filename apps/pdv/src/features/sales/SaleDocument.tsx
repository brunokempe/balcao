import { NFCE_STATUS_LABELS, type SaleDto } from '@balcao/contracts';
import { Alert, Spinner } from '@balcao/ui-kit';
import { Danfe } from '../fiscal/Danfe.tsx';
import { useDanfe } from '../fiscal/fiscal-api.ts';
import { Receipt } from './Receipt.tsx';

/**
 * O que sai para a cliente: o DANFE NFC-e quando a nota foi emitida, ou o comprovante sem valor
 * fiscal quando a loja não emite (ou a nota não saiu), com o motivo à vista de quem atende.
 */
export function SaleDocument({ sale, storeName }: { sale: SaleDto; storeName: string }) {
  const printable = sale.nfce && sale.nfce.status !== 'rejected';
  const danfe = useDanfe(printable ? sale.id : null);
  return (
    <>
      {sale.nfceError && <Alert tone="warning">A NFC-e não saiu: {sale.nfceError}</Alert>}
      {sale.nfce?.status === 'rejected' && (
        <Alert tone="danger">
          {NFCE_STATUS_LABELS.rejected}: {sale.nfce.statusMessage}. Corrija e emita de novo em
          Vendas do dia.
        </Alert>
      )}
      {printable ? (
        danfe.data ? (
          <Danfe danfe={danfe.data} />
        ) : (
          <Spinner />
        )
      ) : (
        <Receipt sale={sale} storeName={storeName} />
      )}
    </>
  );
}
