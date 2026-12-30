import {
  productInput,
  type ItemTaxesInput,
  type ProductDto,
  type ProductInput,
} from '@balcao/contracts';
import {
  Alert,
  Button,
  buttonClassName,
  Card,
  Checkbox,
  MoneyField,
  SelectField,
  TextField,
} from '@balcao/ui-kit';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useForm } from '../../shared/lib/use-form.ts';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { ConfirmButton } from '../../shared/ui/ConfirmButton.tsx';
import { QueryView } from '../../shared/ui/QueryView.tsx';
import { useSession } from '../session/session-api.ts';
import { useDeleteProduct, useProduct, useSaveProduct } from './products-api.ts';
import styles from './products.module.css';

type VariantValues = ProductInput['variants'][number];

const newVariant = (): VariantValues => ({ sku: '', barcode: '', size: '', color: '', stock: 0 });
/** Ponto de partida comum no Simples Nacional; quem confirma é o contador da loja. */
const SUGGESTED_TAXES: ItemTaxesInput = {
  ncm: '',
  cfop: '5102',
  csosn: '102',
  origin: '0',
  cest: '',
  pisCst: '49',
  cofinsCst: '49',
};

const EMPTY: ProductInput = {
  name: '',
  priceCents: 0,
  active: true,
  taxes: null,
  variants: [newVariant()],
};

const toValues = (product: ProductDto): ProductInput => ({
  name: product.name,
  priceCents: product.priceCents,
  active: product.active,
  taxes: product.taxes && { ...product.taxes, cest: product.taxes.cest ?? '' },
  variants: product.variants.map(({ id, sku, barcode, size, color, stock }) => ({
    id,
    sku,
    barcode,
    size,
    color,
    stock,
  })),
});

export function ProductEditorPage() {
  const { id } = useParams();
  const product = useProduct(id ?? null);
  usePageTitle(id ? 'Editar peça' : 'Nova peça');
  if (!id) return <ProductForm />;
  return (
    <QueryView query={product}>{(data) => <ProductForm key={data.id} product={data} />}</QueryView>
  );
}

function ProductForm({ product }: { product?: ProductDto }) {
  const navigate = useNavigate();
  const { data: operator } = useSession();
  const save = useSaveProduct();
  const remove = useDeleteProduct();
  const canEdit = operator?.role === 'owner';
  const { values, set, errors, message, validate, showError } = useForm(
    productInput,
    product ? toValues(product) : EMPTY,
  );

  const setVariant = (index: number, changes: Partial<VariantValues>) =>
    set((current) => ({
      variants: current.variants.map((variant, position) =>
        position === index ? { ...variant, ...changes } : variant,
      ),
    }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const data = validate();
    if (!data) return;
    save.mutate(
      { id: product?.id, data },
      { onSuccess: (saved) => navigate(`/etiquetas/${saved.id}`), onError: showError },
    );
  }

  return (
    <form className={styles.page} onSubmit={submit} noValidate>
      <header className={styles.header}>
        <h1>{product ? product.name : 'Nova peça'}</h1>
        {product && (
          <Link
            to={`/etiquetas/${product.id}`}
            className={buttonClassName({ variant: 'secondary' })}
          >
            Imprimir etiquetas
          </Link>
        )}
      </header>
      <Card className={styles.fields}>
        <TextField
          label="Nome da peça"
          className={styles.wide}
          value={values.name}
          error={errors.name}
          disabled={!canEdit}
          onChange={(event) => set({ name: event.target.value })}
        />
        <MoneyField
          label="Preço"
          valueCents={values.priceCents}
          error={errors.priceCents}
          onValueChange={(priceCents) => set({ priceCents })}
        />
        <Checkbox
          label="À venda no caixa"
          checked={values.active}
          disabled={!canEdit}
          onChange={(event) => set({ active: event.target.checked })}
        />
      </Card>

      <TaxesCard
        taxes={values.taxes ?? null}
        errors={errors}
        onChange={(taxes) => set({ taxes })}
      />

      <Card className={styles.variantsCard}>
        <h2>Tamanhos e cores</h2>
        <p className={styles.note}>
          Deixe o código de barras vazio para o Balcão gerar um. Se a peça já veio com etiqueta do
          fornecedor, bipe o código no campo. O estoque inicial só vale para variações novas;
          depois, use a tela Estoque.
        </p>
        {errors.variants && <Alert tone="danger">{errors.variants}</Alert>}
        {values.variants.map((variant, index) => (
          <fieldset key={variant.id ?? index} className={styles.variant}>
            <legend className={styles.visuallyHidden}>Variação {index + 1}</legend>
            <TextField
              label="Tamanho"
              value={variant.size}
              error={errors[`variants.${index}.size`]}
              onChange={(event) => setVariant(index, { size: event.target.value })}
            />
            <TextField
              label="Cor"
              value={variant.color}
              error={errors[`variants.${index}.color`]}
              onChange={(event) => setVariant(index, { color: event.target.value })}
            />
            <TextField
              label="SKU"
              value={variant.sku}
              error={errors[`variants.${index}.sku`]}
              onChange={(event) => setVariant(index, { sku: event.target.value.toUpperCase() })}
            />
            <TextField
              label="Código de barras"
              value={variant.barcode ?? ''}
              placeholder="Gerar automático"
              inputMode="numeric"
              error={errors[`variants.${index}.barcode`]}
              onChange={(event) => setVariant(index, { barcode: event.target.value })}
            />
            <TextField
              label={variant.id ? 'Em estoque' : 'Estoque inicial'}
              type="number"
              min={0}
              value={variant.stock}
              readOnly={Boolean(variant.id)}
              onChange={(event) => setVariant(index, { stock: Number(event.target.value) || 0 })}
            />
            <Button
              variant="ghost"
              size="sm"
              disabled={values.variants.length === 1}
              onClick={() =>
                set((current) => ({
                  variants: current.variants.filter((_, position) => position !== index),
                }))
              }
            >
              Remover
            </Button>
          </fieldset>
        ))}
        <Button
          variant="secondary"
          onClick={() => set((current) => ({ variants: [...current.variants, newVariant()] }))}
        >
          Adicionar tamanho ou cor
        </Button>
      </Card>

      {message && <Alert tone="danger">{message}</Alert>}
      {canEdit && (
        <div className={styles.actions}>
          <Button type="submit" loading={save.isPending}>
            Salvar e ver etiquetas
          </Button>
          {product && (
            <ConfirmButton
              label="Excluir peça"
              question={`Excluir ${product.name}?`}
              explanation="As vendas antigas continuam no histórico, mas a peça some do caixa."
              mutation={remove}
              input={product.id}
              onDone={() => navigate('/pecas')}
            />
          )}
        </div>
      )}
    </form>
  );
}

interface TaxesCardProps {
  taxes: ItemTaxesInput | null;
  errors: Record<string, string>;
  onChange: (taxes: ItemTaxesInput | null) => void;
}

/** Dados que a NFC-e exige de cada peça. Sem eles a peça vende, mas a nota não sai. */
function TaxesCard({ taxes, errors, onChange }: TaxesCardProps) {
  const update = (changes: Partial<ItemTaxesInput>) =>
    onChange({ ...(taxes ?? SUGGESTED_TAXES), ...changes });
  return (
    <Card className={styles.variantsCard}>
      <h2>Dados fiscais (NFC-e)</h2>
      <p className={styles.note}>
        Confirme com o contador. Os valores sugeridos são comuns no Simples Nacional, mas a
        responsabilidade de cada código é da loja.
      </p>
      {!taxes ? (
        <div>
          <Button variant="secondary" onClick={() => onChange(SUGGESTED_TAXES)}>
            Preencher dados fiscais
          </Button>
        </div>
      ) : (
        <div className={styles.taxes}>
          <TextField
            label="NCM"
            inputMode="numeric"
            hint="8 dígitos, ex.: 61046200"
            value={taxes.ncm}
            error={errors['taxes.ncm']}
            onChange={(event) => update({ ncm: event.target.value.replace(/\D/g, '') })}
          />
          <TextField
            label="CFOP"
            inputMode="numeric"
            value={taxes.cfop}
            error={errors['taxes.cfop']}
            onChange={(event) => update({ cfop: event.target.value.replace(/\D/g, '') })}
          />
          <SelectField
            label="CSOSN"
            value={taxes.csosn}
            onChange={(event) => update({ csosn: event.target.value as ItemTaxesInput['csosn'] })}
          >
            <option value="102">102 - Sem permissão de crédito</option>
            <option value="103">103 - Isenção do ICMS por faixa de receita</option>
            <option value="300">300 - Imune</option>
            <option value="400">400 - Não tributada</option>
          </SelectField>
          <SelectField
            label="Origem"
            value={taxes.origin}
            onChange={(event) => update({ origin: event.target.value as ItemTaxesInput['origin'] })}
          >
            <option value="0">0 - Nacional</option>
            <option value="1">1 - Estrangeira, importação direta</option>
            <option value="2">2 - Estrangeira, adquirida no mercado interno</option>
          </SelectField>
          <TextField
            label="CEST (se houver)"
            inputMode="numeric"
            value={taxes.cest ?? ''}
            error={errors['taxes.cest']}
            onChange={(event) => update({ cest: event.target.value.replace(/\D/g, '') })}
          />
          <TextField
            label="CST do PIS"
            inputMode="numeric"
            value={taxes.pisCst}
            error={errors['taxes.pisCst']}
            onChange={(event) => update({ pisCst: event.target.value.replace(/\D/g, '') })}
          />
          <TextField
            label="CST da COFINS"
            inputMode="numeric"
            value={taxes.cofinsCst}
            error={errors['taxes.cofinsCst']}
            onChange={(event) => update({ cofinsCst: event.target.value.replace(/\D/g, '') })}
          />
        </div>
      )}
    </Card>
  );
}
