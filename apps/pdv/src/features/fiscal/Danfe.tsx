import { PAYMENT_LABELS, type DanfeDto } from '@balcao/contracts';
import { formatMoney } from '@balcao/ui-kit';
import { formatDateTime } from '../../shared/lib/format.ts';
import styles from './danfe.module.css';
import { QrCode } from './QrCode.tsx';

const pad = (value: number, size: number) => String(value).padStart(size, '0');
const formatKey = (key: string) => key.replace(/(\d{4})(?=\d)/g, '$1 ');
const formatCnpj = (cnpj: string) =>
  cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const formatCpf = (cpf: string) => cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');

/**
 * DANFE NFC-e para impressora térmica de 80 mm, na ordem do Manual do DANFE NFC-e:
 * emitente, itens, totais, pagamento, consulta, consumidor, identificação e QR Code.
 */
export function Danfe({ danfe }: { danfe: DanfeDto }) {
  const { nfce, emitter, sale } = danfe;
  const address = emitter.address;
  const units = sale.items.reduce((total, { quantity }) => total + quantity, 0);
  const paid = sale.payment.receivedCents ?? sale.totalCents;
  return (
    <article className={styles.danfe} data-print aria-label="DANFE NFC-e">
      <header className={styles.center}>
        <strong>{emitter.legalName}</strong>
        <span>CNPJ {formatCnpj(emitter.cnpj)}</span>
        <span>
          {address.street}, {address.number}
          {address.complement && ` ${address.complement}`} · {address.district} · {address.city}/
          {address.uf}
        </span>
        <span>Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica</span>
      </header>

      {nfce.environment === 2 && (
        <p className={styles.warning}>EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL</p>
      )}
      {nfce.emissionType === 9 && (
        <p className={styles.warning}>
          EMITIDA EM CONTINGÊNCIA
          <br />
          Pendente de autorização
        </p>
      )}
      {nfce.status === 'canceled' && <p className={styles.warning}>NFC-e CANCELADA</p>}

      <table className={styles.items}>
        <thead>
          <tr>
            <th>Código</th>
            <th>Descrição</th>
            <th>Qtde</th>
            <th>Un</th>
            <th>Vl unit</th>
            <th>Vl total</th>
          </tr>
        </thead>
        <tbody>
          {sale.items.map((item) => (
            <tr key={item.variantId}>
              <td>{item.sku}</td>
              <td>
                {item.productName} {item.size} {item.color}
              </td>
              <td>{item.quantity}</td>
              <td>UN</td>
              <td>{formatMoney(item.unitPriceCents)}</td>
              <td>{formatMoney(item.quantity * item.unitPriceCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className={styles.totals}>
        <dt>Qtde. total de itens</dt>
        <dd>{units}</dd>
        <dt>Valor total R$</dt>
        <dd>{formatMoney(sale.subtotalCents)}</dd>
        {sale.discountCents > 0 && (
          <>
            <dt>Desconto R$</dt>
            <dd>{formatMoney(sale.discountCents)}</dd>
          </>
        )}
        <dt>
          <strong>Valor a pagar R$</strong>
        </dt>
        <dd>
          <strong>{formatMoney(sale.totalCents)}</strong>
        </dd>
        <dt>Forma de pagamento</dt>
        <dd>Valor pago R$</dd>
        <dt>{PAYMENT_LABELS[sale.payment.method]}</dt>
        <dd>{formatMoney(paid)}</dd>
        {sale.payment.changeCents > 0 && (
          <>
            <dt>Troco R$</dt>
            <dd>{formatMoney(sale.payment.changeCents)}</dd>
          </>
        )}
      </dl>

      <section className={styles.center}>
        <span>Consulte pela chave de acesso em</span>
        <span>{nfce.lookupUrl}</span>
        <strong className={styles.key}>{formatKey(nfce.accessKey)}</strong>
      </section>

      <section className={styles.center}>
        {sale.customerCpf ? (
          <span>CONSUMIDOR - CPF {formatCpf(sale.customerCpf)}</span>
        ) : (
          <span>CONSUMIDOR NÃO IDENTIFICADO</span>
        )}
      </section>

      <section className={styles.center}>
        <strong>
          NFC-e nº {pad(nfce.number, 9)} Série {pad(nfce.series, 3)} {formatDateTime(nfce.issuedAt)}
        </strong>
        {nfce.protocolNumber && <span>Protocolo de autorização: {nfce.protocolNumber}</span>}
        {nfce.authorizedAt && <span>Data de autorização: {formatDateTime(nfce.authorizedAt)}</span>}
      </section>

      <QrCode value={nfce.qrCodeUrl} className={styles.qr} />
    </article>
  );
}
