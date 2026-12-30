import {
  PAYMENT_LABELS,
  PAYMENT_METHODS,
  type PaymentMethod,
  type ProductDto,
  type SaleDto,
  type ScannedItemDto,
} from '@balcao/contracts';
import {
  Alert,
  Button,
  Card,
  Dialog,
  EmptyState,
  formatMoney,
  MoneyField,
  OptionPicker,
  QuantityStepper,
  TextField,
} from '@balcao/ui-kit';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../shared/api/http.ts';
import { pluralize } from '../../shared/lib/format.ts';
import { usePageTitle } from '../../shared/lib/use-page-title.ts';
import { lookupCode, useProducts } from '../products/products-api.ts';
import { SaleDocument } from '../sales/SaleDocument.tsx';
import { useRegisterSale } from '../sales/sales-api.ts';
import { useSession } from '../session/session-api.ts';
import { findOffline } from '../../shared/offline/catalog-cache.ts';
import { queueSale } from '../../shared/offline/outbox.ts';
import {
  addItem,
  emptyCart,
  loadCart,
  provisionalSale,
  saveCart,
  setQuantity,
  totals,
  type Cart,
} from './cart.ts';
import styles from './checkout.module.css';

type Notice = { tone: 'danger' | 'warning'; text: string } | null;

/** Bipe curto de erro: quem está no caixa olha para a cliente, não para a tela. */
function beep() {
  try {
    const audio = new AudioContext();
    const oscillator = audio.createOscillator();
    oscillator.frequency.value = 220;
    oscillator.connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + 0.25);
  } catch {
    // Sem som disponível: o aviso na tela basta.
  }
}

export function CheckoutPage() {
  usePageTitle('Caixa');
  const { data: operator } = useSession();
  const [cart, setCart] = useState<Cart>(loadCart);
  const [method, setMethod] = useState<PaymentMethod>('pix');
  const [receivedCents, setReceivedCents] = useState(0);
  const [customerCpf, setCustomerCpf] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [searching, setSearching] = useState(false);
  const [done, setDone] = useState<SaleDto | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const lookup = useMutation({ mutationFn: lookupCode });
  const register = useRegisterSale();
  const sum = totals(cart);
  const changeCents = Math.max(receivedCents - sum.totalCents, 0);
  const missingCash = method === 'cash' && receivedCents > 0 && receivedCents < sum.totalCents;

  useEffect(() => saveCart(cart), [cart]);

  const focusScan = () => scanRef.current?.focus();

  function add(item: ScannedItemDto) {
    const inCart = cart.lines.find((line) => line.item.variant.id === item.variant.id);
    if ((inCart?.quantity ?? 0) + 1 > item.variant.stock) {
      beep();
      setNotice({
        tone: 'warning',
        text: `Só há ${item.variant.stock} de ${item.product.name} (${item.variant.size}, ${item.variant.color}) no estoque.`,
      });
      return;
    }
    setCart((current) => addItem(current, item).cart);
    setNotice(null);
  }

  function scan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = scanRef.current;
    const code = input?.value.trim() ?? '';
    if (!input || !code) return;
    input.value = '';
    lookup.mutate(code, {
      onSuccess: add,
      onError: (error) => {
        // Sem internet, procura no catálogo guardado neste aparelho.
        const saved =
          error instanceof ApiError && error.status === 0 && operator
            ? findOffline(operator.storeId, code)
            : null;
        if (saved) {
          add(saved);
          return;
        }
        beep();
        setNotice({
          tone: 'danger',
          text:
            error instanceof ApiError && error.status === 404
              ? `O código ${code} não está cadastrado.`
              : error.message,
        });
      },
    });
  }

  function startNextSale(sale: SaleDto) {
    setDone(sale);
    setCart(emptyCart());
    setReceivedCents(0);
    setCustomerCpf('');
    setNotice(null);
  }

  function finish() {
    if (cart.lines.length === 0 || missingCash || register.isPending || !operator) return;
    const input = {
      clientId: cart.clientId,
      items: cart.lines.map(({ item, quantity }) => ({ variantId: item.variant.id, quantity })),
      discountCents: sum.discountCents,
      method,
      receivedCents: method === 'cash' ? receivedCents || sum.totalCents : null,
      ...(customerCpf && { customerCpf }),
    };
    register.mutate(input, {
      onSuccess: startNextSale,
      onError: (error) => {
        if (!(error instanceof ApiError) || error.status !== 0) return;
        // Sem internet: a venda fica guardada e vai sozinha depois, com a hora de agora.
        const soldAt = new Date().toISOString();
        queueSale(operator.storeId, { ...input, offline: { soldAt } });
        register.reset();
        startNextSale(provisionalSale(cart, input, operator, soldAt));
      },
    });
  }

  // F2 volta para o leitor e F4 finaliza, para quem trabalha só no teclado.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'F2') {
        event.preventDefault();
        focusScan();
      }
      if (event.key === 'F4') {
        event.preventDefault();
        finish();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className={styles.checkout}>
      <section className={styles.items} aria-label="Peças da venda">
        <form className={styles.scan} onSubmit={scan}>
          <TextField
            ref={scanRef}
            label="Código de barras ou SKU (F2)"
            autoFocus
            autoComplete="off"
            placeholder="Bipe a etiqueta ou digite o código e tecle Enter"
            className={styles.scanField}
          />
          <Button type="submit" loading={lookup.isPending}>
            Adicionar
          </Button>
          <Button variant="secondary" onClick={() => setSearching(true)}>
            Buscar pelo nome
          </Button>
        </form>
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

        {cart.lines.length === 0 ? (
          <EmptyState
            title="Nenhuma peça na venda"
            description="Bipe a etiqueta com o leitor ou busque a peça pelo nome."
          />
        ) : (
          <ul className={styles.lines}>
            {cart.lines.map(({ item, quantity }) => (
              <li key={item.variant.id}>
                <span className={styles.lineName}>
                  <strong>{item.product.name}</strong>
                  <small>
                    {item.variant.size} · {item.variant.color} · {item.variant.sku}
                  </small>
                </span>
                <QuantityStepper
                  label={`Quantidade de ${item.product.name}`}
                  value={quantity}
                  max={item.variant.stock}
                  onChange={(value) =>
                    setCart((current) => setQuantity(current, item.variant.id, value))
                  }
                />
                <span className={styles.money}>
                  {formatMoney(item.product.priceCents * quantity)}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setCart((current) => setQuantity(current, item.variant.id, 0))}
                >
                  Tirar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Card className={styles.payment}>
        <h2>{pluralize(sum.units, 'peça', 'peças')}</h2>
        <dl className={styles.totals}>
          <dt>Subtotal</dt>
          <dd>{formatMoney(sum.subtotalCents)}</dd>
        </dl>
        <MoneyField
          label="Desconto"
          valueCents={cart.discountCents}
          error={cart.discountCents > sum.subtotalCents ? 'Maior que o valor das peças' : undefined}
          onValueChange={(discountCents) => setCart((current) => ({ ...current, discountCents }))}
        />
        <p className={styles.total}>
          <span>Total</span>
          <strong>{formatMoney(sum.totalCents)}</strong>
        </p>
        <OptionPicker
          legend="Pagamento"
          options={PAYMENT_METHODS.map((value) => ({ value, label: PAYMENT_LABELS[value] }))}
          value={method}
          onChange={(value) => setMethod(value as PaymentMethod)}
        />
        {method === 'cash' && (
          <>
            <MoneyField
              label="Valor recebido"
              valueCents={receivedCents}
              error={missingCash ? 'Menor que o total' : undefined}
              onValueChange={setReceivedCents}
            />
            <p className={styles.change}>
              Troco <strong>{formatMoney(changeCents)}</strong>
            </p>
          </>
        )}
        {method !== 'cash' && (
          <p className={styles.hint}>Cobre na maquininha antes de finalizar.</p>
        )}
        <TextField
          label="CPF na nota (opcional)"
          inputMode="numeric"
          autoComplete="off"
          maxLength={14}
          value={customerCpf}
          onChange={(event) => setCustomerCpf(event.target.value.replace(/[^\d.-]/g, ''))}
        />
        {register.error && <Alert tone="danger">{register.error.message}</Alert>}
        <Button
          fullWidth
          size="lg"
          loading={register.isPending}
          disabled={cart.lines.length === 0 || missingCash}
          onClick={finish}
        >
          Finalizar venda (F4)
        </Button>
        {cart.lines.length > 0 && (
          <Button
            variant="ghost"
            fullWidth
            onClick={() => {
              setCart(emptyCart());
              setNotice(null);
              focusScan();
            }}
          >
            Esvaziar venda
          </Button>
        )}
      </Card>

      <Dialog open={searching} title="Buscar peça" onClose={() => setSearching(false)}>
        <ProductPicker
          onPick={(item) => {
            add(item);
            setSearching(false);
            focusScan();
          }}
        />
      </Dialog>

      <Dialog
        open={done !== null}
        title={
          done
            ? done.number
              ? `Venda ${done.number} registrada`
              : 'Venda guardada sem internet'
            : ''
        }
        onClose={() => {
          setDone(null);
          focusScan();
        }}
      >
        {done && (
          <div className={styles.done}>
            <SaleDocument sale={done} storeName={operator?.storeName ?? ''} />
            <div className={styles.doneActions}>
              <Button variant="secondary" onClick={() => window.print()}>
                {done.nfce ? 'Imprimir DANFE' : 'Imprimir comprovante'}
              </Button>
              <Button
                autoFocus
                onClick={() => {
                  setDone(null);
                  focusScan();
                }}
              >
                Nova venda
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** Para peças sem etiqueta: busca pelo nome e escolhe tamanho e cor. */
function ProductPicker({ onPick }: { onPick: (item: ScannedItemDto) => void }) {
  const [search, setSearch] = useState('');
  const products = useProducts(search, 1);
  const active = (products.data?.items ?? []).filter(({ active: isActive }) => isActive);
  return (
    <div className={styles.picker}>
      <TextField
        label="Nome, cor ou SKU"
        type="search"
        autoFocus
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {active.length === 0 && !products.isFetching && <p>Nenhuma peça encontrada.</p>}
      <ul>
        {active.map((product: ProductDto) => (
          <li key={product.id}>
            <strong>
              {product.name} · {formatMoney(product.priceCents)}
            </strong>
            <div className={styles.variants}>
              {product.variants.map((variant) => (
                <Button
                  key={variant.id}
                  size="sm"
                  variant="secondary"
                  disabled={variant.stock === 0}
                  onClick={() => onPick({ product, variant })}
                >
                  {variant.size} · {variant.color} ({variant.stock})
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
