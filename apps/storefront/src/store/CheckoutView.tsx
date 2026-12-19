'use client';

import { formatBRL } from '@opta/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Profile } from '@/lib/account';
import { type CartItem, replaceCart, useCart } from '@/lib/cart';
import type { CartLine, PricedCart, ShippingOption } from '@/lib/storefront';
import { analyticsIds, track } from '@/lib/tracking';
import { Field } from './Field';

type Priced = Extract<CartLine, { totalCents: number }>;
type Method = 'pix' | 'card';

export const digits = (v: string) => v.replace(/\D/g, '');
export const maskZip = (v: string) => digits(v).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');
export const maskCpf = (v: string) =>
  digits(v)
    .slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1-$2');
export const maskPhone = (v: string) => {
  const d = digits(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

export const days = (n: number) => (n === 1 ? '1 dia útil' : `${n} dias úteis`);

/** Mantém o `?loja=` do desenvolvimento nos links e chamadas (em produção a loja vem do endereço). */
function withStore(path: string, slug: string) {
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}loja=${encodeURIComponent(slug)}`;
}

const EMPTY_FORM = {
  name: '',
  email: '',
  phone: '',
  document: '',
  zip: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  state: '',
  note: '',
  marketingOptIn: false,
};
type Form = typeof EMPTY_FORM;

/** Formulário já preenchido com a conta (o endereço é o da última compra). */
function fromAccount(a: Profile | null): Form {
  if (!a) return EMPTY_FORM;
  const ad = a.address;
  return {
    ...EMPTY_FORM,
    name: a.name,
    email: a.email,
    phone: maskPhone(a.phone),
    document: maskCpf(a.document),
    marketingOptIn: a.marketingOptIn,
    ...(ad && {
      zip: maskZip(ad.zip),
      street: ad.street,
      number: ad.number,
      complement: ad.complement ?? '',
      district: ad.district,
      city: ad.city,
      state: ad.state,
    }),
  };
}

/** Campo da API (ex.: `customer.document`) para o campo do formulário. */
const FIELD_OF: Record<string, keyof Form> = {
  'customer.name': 'name',
  'customer.email': 'email',
  'customer.phone': 'phone',
  'customer.document': 'document',
  'address.zip': 'zip',
  zip: 'zip',
  'address.street': 'street',
  'address.number': 'number',
  'address.complement': 'complement',
  'address.district': 'district',
  'address.city': 'city',
  'address.state': 'state',
  customerNote: 'note',
};

/**
 * Finalização da compra, numa página só: dados do cliente, entrega (CEP,
 * endereço e transportadora) e pagamento. Preço, frete e total vêm sempre da
 * loja; o navegador só manda o que o cliente escolheu.
 */
export function CheckoutView({
  slug,
  available,
  contact,
  account,
}: {
  slug: string;
  available: boolean;
  contact: { whatsapp: string | null; email: string | null };
  /** Cliente logado (com a loja vendendo, só quem tem conta chega aqui). */
  account: Profile | null;
}) {
  const router = useRouter();
  const items = useCart(slug);
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const wanted = JSON.stringify(items);

  const [priced, setPriced] = useState<PricedCart | null>(null);
  /** Início do checkout medido uma vez por visita à página. */
  const startedRef = useRef(false);
  const [cartIssue, setCartIssue] = useState(false);
  const [form, setForm] = useState<Form>(() => fromAccount(account));
  const [errors, setErrors] = useState<Partial<Record<keyof Form | 'shipping', string>>>({});
  const [options, setOptions] = useState<ShippingOption[] | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [method, setMethod] = useState<Method>('pix');
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState('');
  const [opening, setOpening] = useState(false);
  const numberRef = useRef<HTMLInputElement>(null);
  // O CEP que veio da conta já tem endereço: não busca de novo no ViaCEP.
  const lastZip = useRef(digits(account?.address?.zip ?? ''));

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setFormError('');
  };

  // Preço da sacola, conferido na loja.
  useEffect(() => {
    const list = JSON.parse(wanted) as CartItem[];
    if (!list.length) return;
    const ctrl = new AbortController();
    fetch(withStore('/api/sacola', slug), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items: list }),
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? (r.json() as Promise<PricedCart>) : Promise.reject(new Error(String(r.status)))))
      .then((cart) => {
        setCartIssue(cart.lines.some((l) => l.status !== 'ok'));
        const lines = cart.lines.filter((l): l is Priced => l.status === 'ok' || l.status === 'reduced');
        setPriced({ ...cart, lines });
        if (!startedRef.current && lines.length) {
          startedRef.current = true;
          track('begin_checkout', {
            valueCents: lines.reduce((s, l) => s + l.totalCents, 0),
            items: lines.map((l) => ({ id: l.productId, name: l.name, variant: l.variantLabel || undefined, priceCents: l.unitPriceCents, quantity: l.quantity })),
          });
        }
      })
      .catch((err: Error) => {
        if (err.name !== 'AbortError') setFormError('Não foi possível carregar a sacola. Confira sua conexão e recarregue a página.');
      });
    return () => ctrl.abort();
  }, [wanted, slug]);

  // Endereço pelo CEP (ViaCEP), uma vez por CEP digitado.
  const zip = digits(form.zip);
  useEffect(() => {
    if (zip.length !== 8 || zip === lastZip.current) return;
    lastZip.current = zip;
    const ctrl = new AbortController();
    fetch(`https://viacep.com.br/ws/${zip}/json/`, { signal: ctrl.signal })
      .then((r) => r.json() as Promise<{ erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string }>)
      .then((a) => {
        if (a.erro) {
          setErrors((e) => ({ ...e, zip: 'CEP não encontrado. Confira os números.' }));
          return;
        }
        setForm((f) => ({
          ...f,
          street: a.logradouro || f.street,
          district: a.bairro || f.district,
          city: a.localidade || f.city,
          state: a.uf || f.state,
        }));
        // Os campos preenchidos pelo CEP deixam de estar em erro.
        setErrors((e) => ({
          ...e,
          zip: undefined,
          ...(a.logradouro && { street: undefined }),
          ...(a.bairro && { district: undefined }),
          ...(a.localidade && { city: undefined }),
          ...(a.uf && { state: undefined }),
        }));
        if (a.logradouro) numberRef.current?.focus();
      })
      .catch(() => {
        // Sem o ViaCEP, o cliente preenche à mão.
      });
    return () => ctrl.abort();
  }, [zip]);

  // Frete: cotado de novo quando muda o CEP ou a sacola.
  useEffect(() => {
    if (!available || zip.length !== 8) return;
    const list = JSON.parse(wanted) as CartItem[];
    if (!list.length) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setQuoting(true);
      setQuoteError('');
      try {
        const res = await fetch(withStore('/api/frete', slug), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ zip, items: list }),
          signal: ctrl.signal,
        });
        const body = (await res.json().catch(() => null)) as { options?: ShippingOption[]; message?: string } | null;
        if (!res.ok || !body?.options) {
          setOptions(null);
          setQuoteError(body?.message ?? 'Não foi possível calcular o frete agora. Tente de novo em instantes.');
          return;
        }
        setOptions(body.options);
        setServiceId((cur) => (body.options!.some((o) => o.id === cur) ? cur : (body.options![0]?.id ?? '')));
        setErrors((e) => ({ ...e, shipping: undefined }));
      } catch (err) {
        if ((err as Error).name !== 'AbortError') setQuoteError('Não foi possível calcular o frete agora. Confira sua conexão.');
      } finally {
        if (!ctrl.signal.aborted) setQuoting(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [zip, wanted, slug, available]);

  const option = zip.length === 8 ? options?.find((o) => o.id === serviceId) : undefined;
  const subtotal = priced?.subtotalCents ?? 0;
  const total = subtotal + (option?.priceCents ?? 0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    const missing: Partial<Record<keyof Form | 'shipping', string>> = {};
    for (const k of ['name', 'email', 'phone', 'document', 'zip', 'street', 'number', 'district', 'city', 'state'] as const) {
      if (!form[k].trim()) missing[k] = 'Preencha este campo.';
    }
    if (!option) missing.shipping = 'Escolha a forma de entrega.';
    if (Object.keys(missing).length) {
      setErrors(missing);
      setFormError('Confira os campos destacados.');
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    setSending(true);
    setFormError('');
    try {
      const res = await fetch(withStore('/api/finalizar', slug), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          customer: { name: form.name, email: form.email, phone: form.phone, document: form.document, marketingOptIn: form.marketingOptIn },
          address: {
            zip: form.zip,
            street: form.street,
            number: form.number,
            complement: form.complement,
            district: form.district,
            city: form.city,
            state: form.state,
          },
          items,
          shippingServiceId: serviceId,
          payment: { method },
          customerNote: form.note,
          analytics: analyticsIds(),
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        id?: string;
        token?: string;
        message?: string;
        code?: string;
        fields?: Record<string, string>;
      } | null;
      if (res.status === 401) {
        // A sessão venceu: entra de novo e volta para cá (a sacola continua).
        router.replace(withStore('/entrar?volta=/finalizar', slug));
        return;
      }
      if (!res.ok || !body?.id || !body.token) {
        const fieldErrors: Partial<Record<keyof Form | 'shipping', string>> = {};
        for (const [k, msg] of Object.entries(body?.fields ?? {})) {
          if (k === 'shippingServiceId') fieldErrors.shipping = msg;
          else if (FIELD_OF[k]) fieldErrors[FIELD_OF[k]] = msg;
        }
        setErrors(fieldErrors);
        const stockIssue = body?.code === 'INSUFFICIENT_STOCK' || !!body?.fields?.items;
        setCartIssue(stockIssue);
        setFormError(body?.message ?? 'Não foi possível fechar o pedido agora. Tente de novo em instantes.');
        return;
      }
      setOpening(true);
      replaceCart(slug, []);
      router.replace(withStore(`/pedido/${body.id}?t=${encodeURIComponent(body.token)}`, slug));
    } catch {
      setFormError('Sem conexão com a loja. Confira sua internet e tente de novo.');
    } finally {
      setSending(false);
    }
  }

  if (!available) {
    const wa = contact.whatsapp ? `https://wa.me/55${digits(contact.whatsapp)}` : null;
    return (
      <div className="sp-empty">
        <h1>Esta loja ainda não vende pelo site</h1>
        <p>Para comprar os produtos da sua sacola, fale direto com a loja.</p>
        {wa ? (
          <a href={wa} className="sp-btn" target="_blank" rel="noopener noreferrer">
            Falar pelo WhatsApp
          </a>
        ) : contact.email ? (
          <a href={`mailto:${contact.email}`} className="sp-btn">
            Enviar e-mail
          </a>
        ) : null}
        <Link href="/carrinho" className="sp-continue">
          Voltar para a sacola
        </Link>
      </div>
    );
  }

  if (opening) {
    return (
      <div className="sp-empty" role="status">
        <h1>Pedido feito</h1>
        <p>Abrindo o pagamento…</p>
      </div>
    );
  }

  if (hydrated && !items.length) {
    return (
      <div className="sp-empty">
        <h1>Sua sacola está vazia</h1>
        <p>Escolha os produtos antes de finalizar a compra.</p>
        <Link href="/produtos" className="sp-btn">
          Ver produtos
        </Link>
      </div>
    );
  }

  const lines = (priced?.lines ?? []) as Priced[];

  return (
    <>
      <header className="sp-page-head">
        <h1>Finalizar compra</h1>
        <Link href="/carrinho" className="sp-back">
          Voltar para a sacola
        </Link>
      </header>

      <form className="sp-checkout-grid" onSubmit={submit} noValidate>
        <div className="sp-steps">
          <fieldset className="sp-step">
            <legend>Seus dados</legend>
            <div className="sp-fields">
              <Field label="Nome completo" error={errors.name} wide>
                {(p) => <input {...p} autoComplete="name" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={120} />}
              </Field>
              <Field label="E-mail" error={errors.email} hint="O da sua conta: é para ele que vai o andamento do pedido.">
                {(p) => <input {...p} type="email" value={form.email} readOnly />}
              </Field>
              <Field label="Celular (WhatsApp)" error={errors.phone}>
                {(p) => (
                  <input {...p} type="tel" autoComplete="tel-national" inputMode="tel" value={form.phone} onChange={(e) => set('phone', maskPhone(e.target.value))} placeholder="(11) 91234-5678" />
                )}
              </Field>
              <Field label="CPF" error={errors.document} hint="Pedido pelo pagamento e pela nota fiscal.">
                {(p) => <input {...p} inputMode="numeric" value={form.document} onChange={(e) => set('document', maskCpf(e.target.value))} placeholder="000.000.000-00" />}
              </Field>
            </div>
          </fieldset>

          <fieldset className="sp-step">
            <legend>Entrega</legend>
            <div className="sp-fields">
              <Field label="CEP" error={errors.zip}>
                {(p) => (
                  <input {...p} autoComplete="postal-code" inputMode="numeric" value={form.zip} onChange={(e) => set('zip', maskZip(e.target.value))} placeholder="00000-000" />
                )}
              </Field>
              <a className="sp-zip-help" href="https://buscacepinter.correios.com.br/app/endereco/index.php" target="_blank" rel="noopener noreferrer">
                Não sei meu CEP
              </a>
              <Field label="Rua" error={errors.street} wide>
                {(p) => <input {...p} autoComplete="address-line1" value={form.street} onChange={(e) => set('street', e.target.value)} maxLength={160} />}
              </Field>
              <Field label="Número" error={errors.number}>
                {(p) => <input {...p} ref={numberRef} value={form.number} onChange={(e) => set('number', e.target.value)} maxLength={20} />}
              </Field>
              <Field label="Complemento (opcional)" error={errors.complement}>
                {(p) => <input {...p} autoComplete="address-line2" value={form.complement} onChange={(e) => set('complement', e.target.value)} maxLength={80} />}
              </Field>
              <Field label="Bairro" error={errors.district}>
                {(p) => <input {...p} value={form.district} onChange={(e) => set('district', e.target.value)} maxLength={80} />}
              </Field>
              <Field label="Cidade" error={errors.city}>
                {(p) => <input {...p} autoComplete="address-level2" value={form.city} onChange={(e) => set('city', e.target.value)} maxLength={80} />}
              </Field>
              <Field label="UF" error={errors.state} narrow>
                {(p) => (
                  <input {...p} autoComplete="address-level1" value={form.state} onChange={(e) => set('state', e.target.value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 2))} />
                )}
              </Field>
            </div>

            <div className="sp-ship" aria-live="polite">
              <h3 id="ship-title">Forma de entrega</h3>
              {zip.length !== 8 ? (
                <p className="sp-ship-hint">Informe o CEP para ver as opções e os prazos.</p>
              ) : quoting && !options ? (
                <p className="sp-ship-hint">Calculando o frete…</p>
              ) : quoteError ? (
                <p className="sp-field-error">{quoteError}</p>
              ) : options ? (
                <div role="radiogroup" aria-labelledby="ship-title" className="sp-choices" aria-busy={quoting}>
                  {options.map((o) => (
                    <label key={o.id} className="sp-choice">
                      <input type="radio" name="ship" value={o.id} checked={serviceId === o.id} onChange={() => setServiceId(o.id)} />
                      <span className="sp-choice-main">
                        <strong>
                          {o.carrier} {o.service}
                        </strong>
                        <span>Chega em até {days(o.deadlineDays)} após o envio</span>
                      </span>
                      <span className="sp-choice-price">{o.priceCents === 0 ? 'Grátis' : formatBRL(o.priceCents)}</span>
                    </label>
                  ))}
                </div>
              ) : null}
              {errors.shipping && <p className="sp-field-error">{errors.shipping}</p>}
            </div>
          </fieldset>

          <fieldset className="sp-step">
            <legend>Pagamento</legend>
            <div role="radiogroup" aria-label="Forma de pagamento" className="sp-choices">
              <label className="sp-choice">
                <input type="radio" name="method" value="pix" checked={method === 'pix'} onChange={() => setMethod('pix')} />
                <span className="sp-choice-main">
                  <strong>Pix</strong>
                  <span>Aprovação na hora. O QR Code aparece na próxima tela e vale por 1 hora.</span>
                </span>
              </label>
              <label className="sp-choice">
                <input type="radio" name="method" value="card" checked={method === 'card'} onChange={() => setMethod('card')} />
                <span className="sp-choice-main">
                  <strong>Cartão de crédito</strong>
                  <span>À vista. Você digita os dados do cartão na página segura de pagamento, fora desta loja.</span>
                </span>
              </label>
            </div>
            <Field label="Recado para a loja (opcional)" error={errors.note} wide>
              {(p) => <textarea {...p} rows={2} value={form.note} onChange={(e) => set('note', e.target.value)} maxLength={500} />}
            </Field>
            <label className="sp-check">
              <input type="checkbox" checked={form.marketingOptIn} onChange={(e) => set('marketingOptIn', e.target.checked)} />
              Quero receber novidades e ofertas da loja por e-mail
            </label>
          </fieldset>
        </div>

        <aside className="sp-summary" aria-label="Resumo do pedido">
          <h2 className="sp-summary-title">Resumo</h2>
          {!priced ? (
            <div className="sp-cart-loading" aria-busy="true" aria-label="Carregando a sacola" />
          ) : (
            <>
              {cartIssue && (
                <p className="sp-notices" role="alert">
                  Algum produto mudou de preço ou de estoque. <Link href="/carrinho">Confira a sacola</Link> antes de continuar.
                </p>
              )}
              <ul className="sp-mini-lines">
                {lines.map((l) => (
                  <li key={l.variantId}>
                    <span className="sp-mini-img">
                      {l.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={l.image} alt="" />
                      ) : (
                        <span className="ph-empty">{l.name.charAt(0)}</span>
                      )}
                      <span className="sp-mini-qty">{l.quantity}</span>
                    </span>
                    <span className="sp-mini-name">
                      {l.name}
                      {l.variantLabel && <small>{l.variantLabel}</small>}
                    </span>
                    <span className="sp-mini-total">{formatBRL(l.totalCents)}</span>
                  </li>
                ))}
              </ul>
              <dl>
                <div>
                  <dt>Subtotal</dt>
                  <dd>{formatBRL(subtotal)}</dd>
                </div>
                <div>
                  <dt>Frete</dt>
                  <dd>{option ? (option.priceCents === 0 ? 'Grátis' : formatBRL(option.priceCents)) : zip.length === 8 ? '—' : 'Informe o CEP'}</dd>
                </div>
                <div className="sp-summary-total">
                  <dt>Total</dt>
                  <dd>{formatBRL(total)}</dd>
                </div>
              </dl>
              {formError && (
                <p className="sp-form-error" role="alert">
                  {formError}
                </p>
              )}
              <button type="submit" className="sp-btn sp-checkout" disabled={sending || !priced.count}>
                {sending ? 'Fechando o pedido…' : method === 'pix' ? 'Pagar com Pix' : 'Ir para o pagamento'}
              </button>
            </>
          )}
        </aside>
      </form>
    </>
  );
}
