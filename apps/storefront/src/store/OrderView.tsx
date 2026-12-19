'use client';

import { formatBRL } from '@opta/shared';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { trackPurchaseOnce } from '@/lib/tracking';
import type { PublicOrder } from '@/lib/storefront';

/** Enquanto espera o pagamento, a página confere a cada tantos segundos. */
const POLL_MS = 5_000;

const days = (n: number) => (n === 1 ? '1 dia útil' : `${n} dias úteis`);
const time = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const date = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' });
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

type Fetched = { kind: 'ok'; order: PublicOrder } | { kind: 'missing' } | { kind: 'error' } | { kind: 'aborted' };

async function fetchOrder(slug: string, id: string, token: string, signal?: AbortSignal): Promise<Fetched> {
  try {
    const res = await fetch(`/api/pedido?loja=${encodeURIComponent(slug)}&id=${encodeURIComponent(id)}&t=${encodeURIComponent(token)}`, {
      cache: 'no-store',
      signal,
    });
    if (res.status === 404) return { kind: 'missing' };
    if (!res.ok) return { kind: 'error' };
    return { kind: 'ok', order: (await res.json()) as PublicOrder };
  } catch (err) {
    return (err as Error).name === 'AbortError' ? { kind: 'aborted' } : { kind: 'error' };
  }
}

const HEAD: Record<PublicOrder['status'], { title: string; tone: 'wait' | 'ok' | 'off' }> = {
  pending: { title: 'Falta pagar', tone: 'wait' },
  paid: { title: 'Pagamento confirmado', tone: 'ok' },
  preparing: { title: 'Em separação', tone: 'ok' },
  shipped: { title: 'Pedido enviado', tone: 'ok' },
  delivered: { title: 'Pedido entregue', tone: 'ok' },
  canceled: { title: 'Pedido cancelado', tone: 'off' },
};

/**
 * Página do pedido do cliente. Esperando pagamento: o Pix (QR Code e copia e
 * cola) ou o botão do cartão, e a página confere sozinha até o pagamento cair.
 * Depois: o andamento, a entrega e o contato da loja.
 */
export function OrderView({ slug, id, token }: { slug: string; id: string; token: string }) {
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [missing, setMissing] = useState(false);
  const [offline, setOffline] = useState(false);
  // Relógio da contagem: só no navegador (0 até o primeiro tique).
  const [now, setNow] = useState(0);
  const [copied, setCopied] = useState(false);

  const apply = useCallback((r: Fetched) => {
    if (r.kind === 'missing') setMissing(true);
    else if (r.kind === 'ok') {
      setOrder(r.order);
      setOffline(false);
    } else if (r.kind === 'error') setOffline(true);
  }, []);

  const load = useCallback(() => fetchOrder(slug, id, token).then(apply), [slug, id, token, apply]);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchOrder(slug, id, token, ctrl.signal).then(apply);
    return () => ctrl.abort();
  }, [slug, id, token, apply]);

  const pending = order?.status === 'pending';

  // Compra confirmada: medida uma vez (o Google pode receber pela API, sem depender desta página).
  useEffect(() => {
    if (!order || order.status === 'pending' || order.status === 'canceled') return;
    trackPurchaseOnce(order.id, {
      transactionId: String(order.number),
      valueCents: order.totalCents,
      shippingCents: order.shippingCents,
      items: order.items.map((i) => ({ id: i.id, name: i.name, variant: i.variantLabel || undefined, priceCents: i.unitPriceCents, quantity: i.quantity })),
    });
  }, [order]);

  // Confere de novo enquanto espera o pagamento (e só com a aba aberta na frente).
  useEffect(() => {
    if (!pending) return;
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const first = setTimeout(() => setNow(Date.now()), 0);
    const onShow = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      clearTimeout(first);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [pending, load]);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Sem permissão: o código continua visível para copiar à mão.
    }
  }

  if (missing) {
    return (
      <div className="sp-empty">
        <h1>Pedido não encontrado</h1>
        <p>Confira se o link está completo, do jeito que você recebeu.</p>
        <Link href="/produtos" className="sp-btn">
          Ver produtos
        </Link>
      </div>
    );
  }
  if (!order) {
    return offline ? (
      <p className="sp-notices" role="alert">
        Não foi possível abrir o pedido agora. Confira sua conexão e recarregue a página.
      </p>
    ) : (
      <div className="sp-cart-loading" aria-busy="true" aria-label="Carregando o pedido" />
    );
  }

  const head = HEAD[order.status];
  const left = order.payment.expiresAt && now ? new Date(order.payment.expiresAt).getTime() - now : null;
  const wa = order.store.whatsapp ? `https://wa.me/55${order.store.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(`Olá! Sobre o meu pedido #${order.number}.`)}` : null;
  const a = order.shipping.address;

  return (
    <>
      <header className="sp-page-head">
        <h1>Pedido #{order.number}</h1>
        <p>Feito em {date(order.placedAt)}</p>
      </header>

      <div className="sp-order">
        <div className="sp-order-main">
          <section className={`sp-order-status is-${head.tone}`} aria-live="polite">
            <h2>{head.title}</h2>

            {pending && order.payment.pix && (
              <>
                <p>Abra o app do seu banco, escolha pagar com Pix e leia o QR Code ou cole o código.</p>
                <div className="sp-pix">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`data:image/png;base64,${order.payment.pix.image}`} alt="QR Code do Pix" width={220} height={220} />
                  <div className="sp-pix-code">
                    <label htmlFor="pix-code">Pix copia e cola</label>
                    <input id="pix-code" readOnly value={order.payment.pix.payload} onFocus={(e) => e.currentTarget.select()} />
                    <button type="button" className="sp-btn" onClick={() => copy(order.payment.pix!.payload)}>
                      {copied ? 'Código copiado' : 'Copiar código'}
                    </button>
                    {left !== null && (
                      <p className="sp-pix-time">
                        {left > 0 ? (
                          <>
                            Vale até {time(order.payment.expiresAt!)} (faltam <span className="sp-num">{clock(left)}</span>)
                          </>
                        ) : (
                          'O prazo acabou. Conferindo o pagamento…'
                        )}
                      </p>
                    )}
                  </div>
                </div>
                <p className="sp-order-note">Esta página confirma sozinha assim que o pagamento cair.</p>
              </>
            )}

            {pending && order.payment.method === 'card' && (
              <>
                <p>Pague com cartão de crédito na página segura de pagamento. Ela abre em outra aba.</p>
                {order.payment.invoiceUrl && (
                  <a className="sp-btn" href={order.payment.invoiceUrl} target="_blank" rel="noopener noreferrer">
                    Pagar {formatBRL(order.totalCents)} com cartão
                  </a>
                )}
                {left !== null && left > 0 && <p className="sp-pix-time">Os produtos ficam reservados até {time(order.payment.expiresAt!)}.</p>}
                <p className="sp-order-note">Depois de pagar, volte para esta aba: ela confirma sozinha.</p>
              </>
            )}

            {(order.status === 'paid' || order.status === 'preparing') && (
              <p>
                A {order.store.name} recebeu seu pedido e vai preparar o envio. O prazo da entrega conta a partir da postagem.
              </p>
            )}
            {order.status === 'shipped' && (
              <p>
                Seu pedido está a caminho.
                {order.shipping.trackingCode && (
                  <>
                    {' '}
                    Código de rastreio: <strong className="sp-num">{order.shipping.trackingCode}</strong>
                  </>
                )}
              </p>
            )}
            {order.status === 'delivered' && <p>Seu pedido foi entregue. Obrigado pela compra!</p>}
            {order.status === 'canceled' && (
              <p>
                {order.payment.paidAt
                  ? 'Este pedido foi cancelado pela loja. Se tiver dúvidas sobre a devolução do valor, fale com ela.'
                  : 'O pagamento não foi feito a tempo e os produtos voltaram para a loja. Se ainda quiser, é só fazer a compra de novo.'}
              </p>
            )}
            {offline && <p className="sp-field-error">Sem conexão agora. A página tenta de novo sozinha.</p>}
          </section>

          <section className="sp-order-block">
            <h2>Entrega</h2>
            <p>
              {a.recipient && (
                <>
                  {a.recipient}
                  <br />
                </>
              )}
              {a.street}, {a.number}
              {a.complement ? ` - ${a.complement}` : ''}
              <br />
              {a.district}, {a.city}/{a.state} - CEP {a.zip.replace(/^(\d{5})(\d{3})$/, '$1-$2')}
            </p>
            {order.shipping.carrier && (
              <p className="sp-order-muted">
                {order.shipping.carrier} {order.shipping.service}
                {order.shipping.deadlineDays != null && `, até ${days(order.shipping.deadlineDays)} após o envio`}
              </p>
            )}
          </section>

          <section className="sp-order-block">
            <h2>Dúvidas sobre o pedido?</h2>
            <p className="sp-order-muted">Guarde o link desta página: é por ele que você acompanha o pedido.</p>
            <p className="sp-order-contact">
              <Link href={`/mensagens?nova=1&pedido=${order.number}`}>Mandar mensagem para a loja</Link>
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer">
                  Falar com a loja pelo WhatsApp
                </a>
              )}
              {order.store.email && <a href={`mailto:${order.store.email}?subject=${encodeURIComponent(`Pedido #${order.number}`)}`}>{order.store.email}</a>}
            </p>
          </section>
        </div>

        <aside className="sp-summary" aria-label="Itens do pedido">
          <h2 className="sp-summary-title">Itens</h2>
          <ul className="sp-mini-lines">
            {order.items.map((l, i) => (
              <li key={i}>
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
              <dd>{formatBRL(order.subtotalCents)}</dd>
            </div>
            {order.discountCents > 0 && (
              <div>
                <dt>Desconto</dt>
                <dd>-{formatBRL(order.discountCents)}</dd>
              </div>
            )}
            <div>
              <dt>Frete</dt>
              <dd>{order.shippingCents === 0 ? 'Grátis' : formatBRL(order.shippingCents)}</dd>
            </div>
            <div className="sp-summary-total">
              <dt>Total</dt>
              <dd>{formatBRL(order.totalCents)}</dd>
            </div>
          </dl>
          <p className="sp-summary-note">{order.payment.method === 'pix' ? 'Pagamento com Pix' : 'Pagamento com cartão de crédito, à vista'}</p>
        </aside>
      </div>
    </>
  );
}
