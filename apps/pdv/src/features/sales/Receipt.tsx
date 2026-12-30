import { PAYMENT_LABELS, type SaleDto } from '@balcao/contracts';
import { formatMoney } from '@balcao/ui-kit';
import { formatDateTime } from '../../shared/lib/format.ts';
import styles from './sales.module.css';

/** Comprovante para imprimir na térmica de 80 mm. Não substitui a NFC-e. */
export function Receipt({ sale, storeName }: { sale: SaleDto; storeName: string }) {
  return (
    <article className={styles.receipt} data-print>
      <header>
        <strong>{storeName}</strong>
        <span>
          {sale.number ? `Venda ${sale.number}` : 'Venda sem internet'} ·{' '}
          {formatDateTime(sale.createdAt)}
        </span>
        {sale.number === 0 && <span>O número sai quando a internet voltar.</span>}
        {sale.status === 'canceled' && <strong>VENDA CANCELADA</strong>}
      </header>
      <table>
        <tbody>
          {sale.items.map((item) => (
            <tr key={item.variantId}>
              <td>
                {item.productName}
                <br />
                <small>
                  {item.size} · {item.color} · {item.quantity} x {formatMoney(item.unitPriceCents)}
                </small>
              </td>
              <td>{formatMoney(item.quantity * item.unitPriceCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl>
        {sale.discountCents > 0 && (
          <>
            <dt>Subtotal</dt>
            <dd>{formatMoney(sale.subtotalCents)}</dd>
            <dt>Desconto</dt>
            <dd>-{formatMoney(sale.discountCents)}</dd>
          </>
        )}
        <dt>
          <strong>Total</strong>
        </dt>
        <dd>
          <strong>{formatMoney(sale.totalCents)}</strong>
        </dd>
        <dt>{PAYMENT_LABELS[sale.payment.method]}</dt>
        <dd>{formatMoney(sale.payment.receivedCents ?? sale.totalCents)}</dd>
        {sale.payment.changeCents > 0 && (
          <>
            <dt>Troco</dt>
            <dd>{formatMoney(sale.payment.changeCents)}</dd>
          </>
        )}
      </dl>
      <footer>
        Atendimento: {sale.operator.name}
        <br />
        Comprovante sem valor fiscal
      </footer>
    </article>
  );
}
