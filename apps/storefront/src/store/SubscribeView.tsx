'use client';

import { formatBRL } from '@opta/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { Profile } from '@/lib/account';
import type { ProductDetail, ShippingOption } from '@/lib/storefront';
import { withStore } from './AuthView';
import { days, digits, maskCpf, maskPhone, maskZip } from './CheckoutView';
import { Field } from './Field';

const maskCard = (v: string) =>
  digits(v)
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, '$1 ');
const maskExpiry = (v: string) => {
  const d = digits(v).slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
};

type Form = {
  name: string;
  phone: string;
  document: string;
  zip: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
  holderName: string;
  cardNumber: string;
  expiry: string;
  ccv: string;
};
type FieldKey = keyof Form | 'shipping' | 'accept';

const EMPTY: Form = {
  name: '',
  phone: '',
  document: '',
  zip: '',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: '',
  state: '',
  holderName: '',
  cardNumber: '',
  expiry: '',
  ccv: '',
};

function fromAccount(a: Profile | null): Form {
  if (!a) return EMPTY;
  const ad = a.address;
  return {
    ...EMPTY,
    name: a.name,
    phone: maskPhone(a.phone),
    document: maskCpf(a.document),
    ...(ad && { zip: maskZip(ad.zip), street: ad.street, number: ad.number, complement: ad.complement ?? '', district: ad.district, city: ad.city, state: ad.state }),
  };
}

/** Campo da API para o campo do formulário. */
const FIELD_OF: Record<string, FieldKey> = {
  'customer.name': 'name',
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
  'card.holderName': 'holderName',
  'card.number': 'cardNumber',
  'card.expiry': 'expiry',
  'card.ccv': 'ccv',
  shippingServiceId: 'shipping',
  acceptRecurring: 'accept',
};

/** Dia do mês de hoje no horário de Brasília (as próximas cobranças caem nele). */
const todayDay = () => Number(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(8, 10));

/**
 * Assinatura mensal: dados, entrega, cartão e o aceite da cobrança automática.
 * O frete é cotado na loja e fica fixo na mensalidade. O cartão vai para o
 * servidor da loja, que repassa ao Asaas sem gravar.
 */
export function SubscribeView({
  slug,
  product,
  variantId,
  available,
  account,
  contact,
}: {
  slug: string;
  product: ProductDetail;
  variantId: string | null;
  available: boolean;
  account: Profile | null;
  contact: { whatsapp: string | null; email: string | null };
}) {
  const router = useRouter();
  const variant = product.variants.find((v) => v.id === variantId) ?? product.variants.find((v) => v.stock > 0) ?? product.variants[0]!;
  const label = Object.values(variant.options).join(' / ');
  const [form, setForm] = useState<Form>(() => fromAccount(account));
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [options, setOptions] = useState<ShippingOption[] | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [accept, setAccept] = useState(false);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState('');
  const [done, setDone] = useState(false);
  const numberRef = useRef<HTMLInputElement>(null);
  const lastZip = useRef(digits(account?.address?.zip ?? ''));

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setFormError('');
  };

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
        setForm((f) => ({ ...f, street: a.logradouro || f.street, district: a.bairro || f.district, city: a.localidade || f.city, state: a.uf || f.state }));
        setErrors((e) => ({ ...e, zip: undefined, street: undefined, district: undefined, city: undefined, state: undefined }));
        if (a.logradouro) numberRef.current?.focus();
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [zip]);

  // Frete do produto até o CEP.
  useEffect(() => {
    if (!available || zip.length !== 8) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setQuoting(true);
      setQuoteError('');
      try {
        const res = await fetch(withStore('/api/assinar/frete', slug), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ zip, variantId: variant.id }),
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
  }, [zip, slug, available, variant.id]);

  const option = zip.length === 8 ? options?.find((o) => o.id === serviceId) : undefined;
  const monthly = variant.priceCents + (option?.priceCents ?? 0);
  const day = todayDay();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    const missing: Partial<Record<FieldKey, string>> = {};
    for (const k of ['name', 'phone', 'document', 'zip', 'street', 'number', 'district', 'city', 'state', 'holderName', 'cardNumber', 'expiry', 'ccv'] as const) {
      if (!form[k].trim()) missing[k] = 'Preencha este campo.';
    }
    if (!option) missing.shipping = 'Escolha a forma de entrega.';
    if (!accept) missing.accept = 'Para assinar, aceite a cobrança mensal automática.';
    if (Object.keys(missing).length) {
      setErrors(missing);
      setFormError('Confira os campos destacados.');
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    setSending(true);
    setFormError('');
    try {
      const res = await fetch(withStore('/api/assinar', slug), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          variantId: variant.id,
          customer: { name: form.name, phone: form.phone, document: form.document },
          address: { zip: form.zip, street: form.street, number: form.number, complement: form.complement, district: form.district, city: form.city, state: form.state },
          shippingServiceId: serviceId,
          card: { holderName: form.holderName, number: form.cardNumber, expiry: form.expiry, ccv: form.ccv },
          acceptRecurring: accept,
        }),
      });
      const body = (await res.json().catch(() => null)) as { id?: string; message?: string; fields?: Record<string, string> } | null;
      if (res.status === 401) {
        router.replace(withStore(`/entrar?volta=${encodeURIComponent(`/assinar/${product.slug}?v=${variant.id}`)}`, slug));
        return;
      }
      if (!res.ok || !body?.id) {
        const fieldErrors: Partial<Record<FieldKey, string>> = {};
        for (const [k, msg] of Object.entries(body?.fields ?? {})) if (FIELD_OF[k]) fieldErrors[FIELD_OF[k]] = msg;
        setErrors(fieldErrors);
        setFormError(body?.message ?? 'Não foi possível concluir a assinatura agora. Tente de novo em instantes.');
        return;
      }
      // Os dados do cartão saem da tela assim que a assinatura é feita.
      setForm((f) => ({ ...f, holderName: '', cardNumber: '', expiry: '', ccv: '' }));
      setDone(true);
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
        <p>Para assinar, fale direto com a loja.</p>
        {wa ? (
          <a href={wa} className="sp-btn" target="_blank" rel="noopener noreferrer">
            Falar pelo WhatsApp
          </a>
        ) : contact.email ? (
          <a href={`mailto:${contact.email}`} className="sp-btn">
            Enviar e-mail
          </a>
        ) : null}
      </div>
    );
  }

  if (done) {
    return (
      <div className="sp-empty" role="status">
        <h1>Assinatura feita</h1>
        <p>
          A primeira mensalidade de {formatBRL(monthly)} foi cobrada no seu cartão e o pedido deste mês já está com a loja. As próximas cobranças
          acontecem todo dia {day}. Você acompanha os envios e pode cancelar quando quiser em Minha conta.
        </p>
        <Link href={withStore('/conta', slug)} className="sp-btn">
          Ir para Minha conta
        </Link>
      </div>
    );
  }

  if (variant.stock < 1) {
    return (
      <div className="sp-empty">
        <h1>Sem estoque no momento</h1>
        <p>{product.name} está esgotado agora. Volte em breve para assinar.</p>
        <Link href={withStore(`/produtos/${product.slug}`, slug)} className="sp-btn">
          Voltar ao produto
        </Link>
      </div>
    );
  }

  return (
    <>
      <header className="sp-page-head">
        <h1>Assinar {product.name}</h1>
        <Link href={withStore(`/produtos/${product.slug}`, slug)} className="sp-back">
          Voltar ao produto
        </Link>
      </header>

      <form className="sp-checkout-grid" onSubmit={submit} noValidate autoComplete="on">
        <div className="sp-steps">
          <fieldset className="sp-step">
            <legend>Seus dados</legend>
            <div className="sp-fields">
              <Field label="Nome completo" error={errors.name} wide>
                {(p) => <input {...p} autoComplete="name" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={120} />}
              </Field>
              <Field label="Celular (WhatsApp)" error={errors.phone}>
                {(p) => <input {...p} type="tel" autoComplete="tel-national" inputMode="tel" value={form.phone} onChange={(e) => set('phone', maskPhone(e.target.value))} placeholder="(11) 91234-5678" />}
              </Field>
              <Field label="CPF" error={errors.document} hint="Do titular do cartão.">
                {(p) => <input {...p} inputMode="numeric" value={form.document} onChange={(e) => set('document', maskCpf(e.target.value))} placeholder="000.000.000-00" />}
              </Field>
            </div>
          </fieldset>

          <fieldset className="sp-step">
            <legend>Entrega todo mês</legend>
            <div className="sp-fields">
              <Field label="CEP" error={errors.zip}>
                {(p) => <input {...p} autoComplete="postal-code" inputMode="numeric" value={form.zip} onChange={(e) => set('zip', maskZip(e.target.value))} placeholder="00000-000" />}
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
                {(p) => <input {...p} autoComplete="address-level1" value={form.state} onChange={(e) => set('state', e.target.value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 2))} />}
              </Field>
            </div>

            <div className="sp-ship" aria-live="polite">
              <h3 id="ship-title">Forma de entrega</h3>
              {zip.length !== 8 ? (
                <p className="sp-ship-hint">Informe o CEP para ver as opções. O frete escolhido fica fixo na mensalidade.</p>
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
                        <span>Chega em até {days(o.deadlineDays)} após cada envio</span>
                      </span>
                      <span className="sp-choice-price">{o.priceCents === 0 ? 'Grátis' : `${formatBRL(o.priceCents)}/mês`}</span>
                    </label>
                  ))}
                </div>
              ) : null}
              {errors.shipping && <p className="sp-field-error">{errors.shipping}</p>}
            </div>
          </fieldset>

          <fieldset className="sp-step">
            <legend>Cartão de crédito</legend>
            <p className="sp-field-hint sp-card-note">
              O cartão é enviado por conexão segura direto ao Asaas, que faz as cobranças mensais. A loja não grava os dados do cartão.
            </p>
            <div className="sp-fields">
              <Field label="Número do cartão" error={errors.cardNumber} wide>
                {(p) => <input {...p} autoComplete="cc-number" inputMode="numeric" value={form.cardNumber} onChange={(e) => set('cardNumber', maskCard(e.target.value))} placeholder="0000 0000 0000 0000" />}
              </Field>
              <Field label="Nome impresso no cartão" error={errors.holderName} wide>
                {(p) => <input {...p} autoComplete="cc-name" value={form.holderName} onChange={(e) => set('holderName', e.target.value.toUpperCase())} maxLength={100} />}
              </Field>
              <Field label="Validade" error={errors.expiry}>
                {(p) => <input {...p} autoComplete="cc-exp" inputMode="numeric" value={form.expiry} onChange={(e) => set('expiry', maskExpiry(e.target.value))} placeholder="MM/AA" />}
              </Field>
              <Field label="Código de segurança" error={errors.ccv}>
                {(p) => <input {...p} autoComplete="cc-csc" inputMode="numeric" value={form.ccv} onChange={(e) => set('ccv', digits(e.target.value).slice(0, 4))} placeholder="CVV" />}
              </Field>
            </div>
          </fieldset>
        </div>

        <aside className="sp-summary" aria-label="Resumo da assinatura">
          <h2 className="sp-summary-title">Sua assinatura</h2>
          <ul className="sp-mini-lines">
            <li>
              <span className="sp-mini-img">
                {product.images[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={product.images[0].url} alt="" />
                ) : (
                  <span className="ph-empty">{product.name.charAt(0)}</span>
                )}
              </span>
              <span className="sp-mini-name">
                {product.name}
                <small>{label ? `${label} · ` : ''}1 por mês</small>
              </span>
              <span className="sp-mini-total">{formatBRL(variant.priceCents)}</span>
            </li>
          </ul>
          <dl>
            <div>
              <dt>Produto</dt>
              <dd>{formatBRL(variant.priceCents)}</dd>
            </div>
            <div>
              <dt>Frete</dt>
              <dd>{option ? (option.priceCents === 0 ? 'Grátis' : formatBRL(option.priceCents)) : zip.length === 8 ? '—' : 'Informe o CEP'}</dd>
            </div>
            <div className="sp-summary-total">
              <dt>Por mês</dt>
              <dd>{formatBRL(monthly)}</dd>
            </div>
          </dl>
          <ul className="sp-sub-rules">
            <li>A primeira mensalidade é cobrada agora; as próximas, todo dia {day}, no mesmo cartão.</li>
            <li>Cada mês pago vira um envio para o endereço acima.</li>
            <li>Cancele quando quiser em Minha conta, sem multa. O mês já pago continua valendo.</li>
          </ul>
          <label className="sp-check sp-sub-accept" data-invalid={errors.accept ? true : undefined}>
            <input
              type="checkbox"
              checked={accept}
              aria-invalid={errors.accept ? true : undefined}
              onChange={(e) => {
                setAccept(e.target.checked);
                setErrors((er) => ({ ...er, accept: undefined }));
              }}
            />
            <span>
              Autorizo a cobrança automática de {formatBRL(monthly)} por mês neste cartão até eu cancelar, e aceito os{' '}
              <Link href={`${withStore('/termos', slug)}#assinatura`} target="_blank">
                termos da assinatura
              </Link>
              .
            </span>
          </label>
          {errors.accept && <p className="sp-field-error">{errors.accept}</p>}
          {formError && (
            <p className="sp-form-error" role="alert">
              {formError}
            </p>
          )}
          <button type="submit" className="sp-btn sp-checkout" disabled={sending}>
            {sending ? 'Assinando…' : `Assinar por ${formatBRL(monthly)}/mês`}
          </button>
        </aside>
      </form>
    </>
  );
}
