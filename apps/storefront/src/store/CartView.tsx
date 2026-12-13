'use client';

import { formatBRL } from '@opta/shared';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { type CartItem, removeFromCart, replaceCart, setCartQuantity, useCart } from '@/lib/cart';
import type { CartLine, PricedCart } from '@/lib/storefront';

type Priced = Extract<CartLine, { totalCents: number }>;

/**
 * Sacola: os itens guardados no navegador, com preço e estoque conferidos na
 * loja a cada mudança. Se algo saiu da loja ou o estoque baixou, a sacola se
 * acerta sozinha e avisa o cliente do que mudou.
 */
export function CartView({ slug }: { slug: string }) {
  const items = useCart(slug);
  // No servidor a sacola é sempre vazia: espera o navegador para não piscar "vazia".
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [priced, setPriced] = useState<PricedCart | null>(null);
  const [error, setError] = useState('');
  const [notices, setNotices] = useState<string[]>([]);
  const wanted = JSON.stringify(items);

  useEffect(() => {
    const list = JSON.parse(wanted) as CartItem[];
    if (!list.length) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/sacola?loja=${encodeURIComponent(slug)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ items: list }),
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const cart = (await res.json()) as PricedCart;
        setError('');
        // Acerta a sacola guardada com o que a loja tem de verdade.
        const changes: string[] = [];
        const keep: CartItem[] = [];
        for (const l of cart.lines) {
          if (l.status === 'removed') changes.push('Um produto da sua sacola não está mais à venda e foi retirado.');
          else if (l.status === 'unavailable') changes.push(`${l.name} esgotou e saiu da sacola.`);
          else {
            if (l.status === 'reduced') changes.push(`${l.name}: só ${l.stock === 1 ? 'resta 1 unidade' : `restam ${l.stock} unidades`}. Ajustamos a quantidade.`);
            keep.push({ variantId: l.variantId, quantity: l.quantity });
          }
        }
        if (changes.length) {
          setNotices((n) => [...n, ...changes]);
          replaceCart(slug, keep);
        }
        setPriced({ ...cart, lines: cart.lines.filter((l): l is Priced => l.status === 'ok' || l.status === 'reduced') });
      } catch (err) {
        if ((err as Error).name !== 'AbortError') setError('Não foi possível atualizar a sacola agora. Confira sua conexão e recarregue a página.');
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [wanted, slug]);

  const lines = (priced?.lines ?? []) as Priced[];

  return (
    <>
      <header className="sp-page-head">
        <h1>Sacola</h1>
        {items.length > 0 && priced && priced.count > 0 && (
          <p>
            {priced.count} {priced.count === 1 ? 'item' : 'itens'}
          </p>
        )}
      </header>

      {notices.length > 0 && (
        <ul className="sp-notices" role="status">
          {notices.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      {error && (
        <p className="sp-notices" role="alert">
          {error}
        </p>
      )}

      {hydrated && !items.length ? (
        <div className="sp-empty">
          <h2>Sua sacola está vazia</h2>
          <p>Os produtos que você adicionar aparecem aqui.</p>
          <Link href="/produtos" className="sp-btn">
            Ver produtos
          </Link>
        </div>
      ) : !hydrated || !priced ? (
        <div className="sp-cart-loading" aria-busy="true" aria-label="Carregando a sacola" />
      ) : (
        <div className="sp-cart">
          <ul className="sp-lines">
            {lines.map((l) => (
              <li key={l.variantId} className="sp-line">
                <Link href={`/produtos/${l.productSlug}`} className="sp-line-img">
                  {l.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={l.image} alt="" />
                  ) : (
                    <span className="ph-empty">{l.name.charAt(0)}</span>
                  )}
                </Link>
                <div className="sp-line-info">
                  <Link href={`/produtos/${l.productSlug}`} className="sp-line-name">
                    {l.name}
                  </Link>
                  {l.variantLabel && <span className="sp-line-variant">{l.variantLabel}</span>}
                  <span className="sp-line-unit">
                    {formatBRL(l.unitPriceCents)}
                    {l.compareAtPriceCents && <s>{formatBRL(l.compareAtPriceCents)}</s>}
                  </span>
                </div>
                <div className="sp-line-qty">
                  <div className="sp-qty" role="group" aria-label={`Quantidade de ${l.name}`}>
                    <button type="button" aria-label="Menos um" onClick={() => setCartQuantity(slug, l.variantId, l.quantity - 1)}>
                      −
                    </button>
                    <output>{l.quantity}</output>
                    <button type="button" aria-label="Mais um" disabled={l.quantity >= l.stock} onClick={() => setCartQuantity(slug, l.variantId, l.quantity + 1)}>
                      +
                    </button>
                  </div>
                  <button type="button" className="sp-remove" onClick={() => removeFromCart(slug, l.variantId)}>
                    Remover
                  </button>
                </div>
                <strong className="sp-line-total">{formatBRL(l.totalCents)}</strong>
              </li>
            ))}
          </ul>

          <aside className="sp-summary" aria-label="Resumo">
            <dl>
              <div>
                <dt>Subtotal</dt>
                <dd>{formatBRL(priced.subtotalCents)}</dd>
              </div>
              <div>
                <dt>Frete</dt>
                <dd>Calculado na finalização</dd>
              </div>
              <div className="sp-summary-total">
                <dt>Total</dt>
                <dd>{formatBRL(priced.subtotalCents)}</dd>
              </div>
            </dl>
            <button type="button" className="sp-btn sp-checkout" disabled>
              Finalizar compra
            </button>
            <p className="sp-summary-note">O pagamento online chega em breve. Cupom e frete entram na finalização.</p>
            <Link href="/produtos" className="sp-continue">
              Continuar comprando
            </Link>
          </aside>
        </div>
      )}
    </>
  );
}
