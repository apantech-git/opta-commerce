'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { addToCart, cartCount, useCart } from '@/lib/cart';
import { track } from '@/lib/tracking';

/** Link da sacola com a quantidade de itens, atualizada na hora. */
export function CartLink({
  slug,
  className,
  countClassName,
  children,
  inline,
}: {
  slug: string;
  className?: string;
  countClassName?: string;
  children: ReactNode;
  /** Mostra a quantidade como texto ("Sacola (2)") em vez de bolinha. */
  inline?: boolean;
}) {
  const n = cartCount(useCart(slug));
  return (
    <Link href="/carrinho" className={className} aria-label={`Sacola, ${n} ${n === 1 ? 'item' : 'itens'}`}>
      {children}
      {inline ? n > 0 && <span className={countClassName}>({n})</span> : <span className={countClassName}>{n}</span>}
    </Link>
  );
}

/**
 * Botão "Adicionar" do cartão (modelo Mercado). Com uma variação só, põe direto
 * na sacola; com opções, leva para a página do produto escolher.
 */
export function QuickAdd({
  slug,
  variantId,
  href,
  inStock,
  className,
  item,
}: {
  slug: string;
  variantId: string | null;
  href: string;
  inStock: boolean;
  className?: string;
  /** Para a medição (Google Analytics e Pixel). */
  item?: { id: string; name: string; priceCents: number };
}) {
  const [done, setDone] = useState(false);
  const router = useRouter();
  if (!inStock) {
    return (
      <button type="button" className={className} disabled>
        Esgotado
      </button>
    );
  }
  if (!variantId) {
    return (
      <Link href={href} className={className} data-variant="outline">
        Escolher opções
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={className}
      data-done={done || undefined}
      onClick={(e) => {
        e.preventDefault();
        if (done) return router.push('/carrinho');
        addToCart(slug, variantId, 1);
        if (item) track('add_to_cart', { valueCents: item.priceCents, items: [{ ...item, quantity: 1 }] });
        setDone(true);
      }}
    >
      <span aria-live="polite">{done ? 'Na sacola: ver' : 'Adicionar'}</span>
    </button>
  );
}

/** Ordem do catálogo: muda a URL assim que o cliente escolhe. */
export function SortSelect({ value, options, hrefFor, className }: { value: string; options: { value: string; label: string }[]; hrefFor: Record<string, string>; className?: string }) {
  const router = useRouter();
  return (
    <label className={className}>
      <span>Ordenar</span>
      <select value={value} onChange={(e) => router.push(hrefFor[e.target.value] ?? '/produtos')}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
