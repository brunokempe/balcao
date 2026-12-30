import type { ProductDto } from '@balcao/contracts';
import { Alert, Button, formatMoney } from '@balcao/ui-kit';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { QueryView } from '../../shared/ui/QueryView.tsx';
import { Barcode, canPrintBarcode } from './Barcode.tsx';
import { useProduct } from './products-api.ts';
import styles from './products.module.css';

export function LabelsPage() {
  usePageTitle('Etiquetas');
  const { id = '' } = useParams();
  return (
    <QueryView query={useProduct(id)}>
      {(product) => <Labels key={product.id} product={product} />}
    </QueryView>
  );
}

/** Uma etiqueta por peça em estoque, por padrão; dá para mudar a quantidade antes de imprimir. */
function Labels({ product }: { product: ProductDto }) {
  const [copies, setCopies] = useState<Record<string, number>>(() =>
    Object.fromEntries(product.variants.map(({ id, stock }) => [id, stock])),
  );
  const unprintable = product.variants.filter(({ barcode }) => !canPrintBarcode(barcode));
  const labels = product.variants.flatMap((variant) =>
    canPrintBarcode(variant.barcode)
      ? Array.from({ length: copies[variant.id] ?? 0 }, (_, copy) => ({ variant, copy }))
      : [],
  );

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>Etiquetas de {product.name}</h1>
        <Link to={`/pecas/${product.id}`}>Voltar para a peça</Link>
      </header>
      <ul className={styles.copies}>
        {product.variants.map((variant) => (
          <li key={variant.id}>
            <label>
              {variant.size} · {variant.color}
              <input
                type="number"
                min={0}
                max={500}
                value={copies[variant.id] ?? 0}
                onChange={(event) =>
                  setCopies((current) => ({
                    ...current,
                    [variant.id]: Math.min(Math.max(Number(event.target.value) || 0, 0), 500),
                  }))
                }
              />
            </label>
          </li>
        ))}
      </ul>
      {unprintable.length > 0 && (
        <Alert tone="warning">
          {unprintable.map(({ sku }) => sku).join(', ')}: o código não é EAN e não sai aqui. Use a
          etiqueta do fornecedor ou apague o código na peça para o Balcão gerar um novo.
        </Alert>
      )}
      <div className={styles.actions}>
        <Button disabled={labels.length === 0} onClick={() => window.print()}>
          Imprimir {labels.length} {labels.length === 1 ? 'etiqueta' : 'etiquetas'}
        </Button>
      </div>
      <div className={styles.sheet} data-print>
        {labels.map(({ variant, copy }) => (
          <div key={`${variant.id}-${copy}`} className={styles.label}>
            <strong>{product.name}</strong>
            <span>
              {variant.size} · {variant.color}
            </span>
            <strong className={styles.labelPrice}>{formatMoney(product.priceCents)}</strong>
            <Barcode code={variant.barcode} className={styles.labelBarcode} />
            <span className={styles.labelCode}>{variant.barcode}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
