'use client';

import { formatBRL } from '@opta/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { addToCart } from '@/lib/cart';
import { track } from '@/lib/tracking';
import { withStore } from './AuthView';
import type { ProductDetail, ProductVariant } from '@/lib/storefront';

/** Fotos do produto: a grande e as miniaturas para trocar. */
export function Gallery({ images, name }: { images: ProductDetail['images']; name: string }) {
  const [i, setI] = useState(0);
  if (!images.length) {
    return (
      <div className="sp-gallery">
        <span className="sp-gallery-main ph-empty" aria-hidden="true">
          {name.charAt(0)}
        </span>
      </div>
    );
  }
  const current = images[Math.min(i, images.length - 1)]!;
  return (
    <div className="sp-gallery">
      {/* eslint-disable-next-line @next/next/no-img-element -- fotos vêm da API da loja, já em WebP */}
      <img src={current.url} alt={current.alt} className="sp-gallery-main" />
      {images.length > 1 && (
        <div className="sp-thumbs" role="group" aria-label="Fotos do produto">
          {images.map((img, n) => (
            <button key={img.url} type="button" aria-pressed={n === i} aria-label={`Foto ${n + 1} de ${images.length}`} onClick={() => setI(n)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const matches = (v: ProductVariant, sel: Record<string, string>) => Object.entries(sel).every(([k, val]) => v.options[k] === val);

/** Preço, opções, quantidade e o botão da sacola. */
export function ProductBuy({ product, slug, whatsapp }: { product: ProductDetail; slug: string; whatsapp: string | null }) {
  const { variants, options } = product;
  // Começa na primeira variação com estoque.
  const first = variants.find((v) => v.stock > 0) ?? variants[0]!;
  const [sel, setSel] = useState<Record<string, string>>(() => ({ ...first.options }));
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState<number | null>(null);

  const variant = options.length ? (variants.find((v) => options.every((o) => v.options[o.name] === sel[o.name])) ?? null) : variants[0]!;
  const minPrice = Math.min(...variants.map((v) => v.priceCents));
  const priceCents = variant?.priceCents ?? minPrice;
  const compare = variant?.compareAtPriceCents ?? null;
  const stock = variant?.stock ?? 0;
  const pct = compare ? Math.round((1 - priceCents / compare) * 100) : 0;

  /** Um valor existe junto com o resto do que foi escolhido? E tem estoque? */
  function state(name: string, value: string): 'ok' | 'out' | 'none' {
    const want = { ...sel, [name]: value };
    const exact = variants.filter((v) => matches(v, want));
    if (exact.length) return exact.some((v) => v.stock > 0) ? 'ok' : 'out';
    return variants.some((v) => v.options[name] === value) ? 'ok' : 'none';
  }

  function pick(name: string, value: string) {
    let next = { ...sel, [name]: value };
    // Se a combinação não existe, ajusta as outras opções para uma variação que tenha esse valor.
    if (!variants.some((v) => matches(v, next))) {
      const alt = variants.find((v) => v.options[name] === value && v.stock > 0) ?? variants.find((v) => v.options[name] === value);
      if (alt) next = { ...alt.options };
    }
    setSel(next);
    setQty(1);
    setAdded(null);
  }

  // Produto visto (só conta se o cliente aceitou os cookies).
  useEffect(() => {
    track('view_item', { valueCents: minPrice, items: [{ id: product.id, name: product.name, priceCents: minPrice, quantity: 1 }] });
  }, [product.id, product.name, minPrice]);

  function add() {
    if (!variant || stock < 1) return;
    addToCart(slug, variant.id, qty, stock);
    track('add_to_cart', {
      valueCents: priceCents * qty,
      items: [{ id: product.id, name: product.name, variant: Object.values(variant.options).join(' / ') || undefined, priceCents, quantity: qty }],
    });
    setAdded(qty);
  }

  return (
    <div className="sp-buy">
      <p className="sp-price">
        <strong>{formatBRL(priceCents)}</strong>
        {product.subscription && <span className="sp-per">/mês</span>}
        {compare && <s>{formatBRL(compare)}</s>}
        {pct > 0 && <span className="sp-off">−{pct}%</span>}
      </p>

      {options.map((o) => (
        <fieldset key={o.name} className="sp-option">
          <legend>
            {o.name}: <strong>{sel[o.name]}</strong>
          </legend>
          <div className="sp-values">
            {o.values.map((val) => {
              const st = state(o.name, val);
              return (
                <button
                  key={val}
                  type="button"
                  aria-pressed={sel[o.name] === val}
                  data-out={st === 'out' || undefined}
                  disabled={st === 'none'}
                  onClick={() => pick(o.name, val)}
                  title={st === 'out' ? 'Esgotado' : undefined}
                >
                  {val}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}

      {!variant ? (
        <p className="sp-stock" role="status">
          Essa combinação não existe. Escolha outra opção.
        </p>
      ) : stock < 1 ? (
        <p className="sp-stock" role="status">
          Esgotado{options.length ? ' nesta opção' : ''}.
        </p>
      ) : product.subscription ? (
        <div className="sp-sub-box">
          <p>
            <strong>Assinatura mensal.</strong> Você recebe {product.name} todo mês e paga automaticamente no cartão, com o frete somado. Cancele quando
            quiser, em Minha conta.
          </p>
          <Link href={withStore(`/assinar/${product.slug}?v=${variant.id}`, slug)} className="sp-btn sp-add">
            Assinar por {formatBRL(priceCents)}/mês
          </Link>
          <Link href={`${withStore('/termos', slug)}#assinatura`} className="sp-sub-terms">
            Como funciona a assinatura
          </Link>
        </div>
      ) : (
        <>
          <div className="sp-buy-row">
            <div className="sp-qty" role="group" aria-label="Quantidade">
              <button type="button" aria-label="Menos um" disabled={qty <= 1} onClick={() => setQty((q) => Math.max(1, q - 1))}>
                −
              </button>
              <output aria-live="polite">{qty}</output>
              <button type="button" aria-label="Mais um" disabled={qty >= stock} onClick={() => setQty((q) => Math.min(stock, q + 1))}>
                +
              </button>
            </div>
            <button type="button" className="sp-btn sp-add" onClick={add}>
              Adicionar à sacola
            </button>
          </div>
          {stock <= 3 && <p className="sp-stock">Últimas {stock === 1 ? 'unidade' : `${stock} unidades`}.</p>}
        </>
      )}

      {added !== null && (
        <p className="sp-added" role="status">
          {added === 1 ? 'Adicionado' : `${added} adicionados`} à sacola. <Link href="/carrinho">Ver sacola</Link>
        </p>
      )}

      {whatsapp && (
        <a
          className="sp-ask"
          href={`https://wa.me/55${whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(`Olá! Tenho uma dúvida sobre ${product.name}.`)}`}
          target="_blank"
          rel="noreferrer"
        >
          Tirar dúvida pelo WhatsApp
        </a>
      )}
    </div>
  );
}
