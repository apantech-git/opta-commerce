import { formatBRL, inkOn, type AppearanceColors } from '@opta/shared';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import type { StoreProduct } from '@/lib/storefront';

/** Cores da loja como variáveis CSS, com a tinta legível sobre a cor principal e a de apoio. */
export function themeVars(c: AppearanceColors): CSSProperties {
  return {
    '--c-primary': c.primary,
    '--c-accent': c.accent,
    '--c-bg': c.background,
    '--c-text': c.text,
    '--c-on-primary': inkOn(c.primary),
    '--c-on-accent': inkOn(c.accent),
  } as CSSProperties;
}

export const price = (cents: number) => formatBRL(cents);

/** Maior desconto entre os produtos (para o selo de oferta), em %. */
export function biggestDiscount(products: StoreProduct[]): number {
  let best = 0;
  for (const p of products) {
    if (p.compareAtPriceCents) best = Math.max(best, Math.round((1 - p.priceCents / p.compareAtPriceCents) * 100));
  }
  return best;
}

/** "3 cores", "2 armações": o que muda entre as variações do produto. */
export function variantsLabel(p: StoreProduct): string {
  const o = p.options.find((x) => x.count > 1);
  if (!o) return '';
  const name = o.name.toLowerCase();
  const plural: Record<string, string> = { cor: 'cores', tamanho: 'tamanhos', armação: 'armações', lente: 'lentes', modelo: 'modelos' };
  return `${o.count} ${plural[name] ?? `opções de ${name}`}`;
}

export const productHref = (p: StoreProduct) => `/produtos/${p.slug}`;

export function ProductImage({ p, className }: { p: StoreProduct; className?: string }) {
  if (!p.image) {
    return (
      <span className={`ph-empty ${className ?? ''}`} aria-hidden="true">
        {p.name.charAt(0)}
      </span>
    );
  }
  return (
    <span className={`ph ${className ?? ''}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- fotos vêm da API da loja, já em WebP */}
      <img src={p.image} alt={p.name} loading="lazy" />
      {p.hoverImage && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.hoverImage} alt="" loading="lazy" className="ph-hover" />
      )}
    </span>
  );
}

/** onPrimary: o logo fica sobre a cor principal; se ela for escura, a imagem vira branca para não sumir. */
export function Logo({ name, url, className, onPrimary }: { name: string; url: string | null; className?: string; onPrimary?: string }) {
  const invert = onPrimary !== undefined && inkOn(onPrimary) === '#ffffff';
  return (
    <Link href="/" className={className} data-invert={invert || undefined} aria-label={`${name}, página inicial`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} />
      ) : (
        <span>{name}</span>
      )}
    </Link>
  );
}

const icons = {
  bag: 'M5 8h14l-1 12H6L5 8Zm4 0V6a3 3 0 0 1 6 0v2',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-3.5-3.5',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  arrow: 'M7 17 17 7M9 7h8v8',
  right: 'M5 12h14M13 6l6 6-6 6',
  left: 'M19 12H5M11 6l-6 6 6 6',
  whatsapp: 'M4 20l1.3-3.9A8 8 0 1 1 8 19l-4 1Zm5-11c0 3 3 6 6 6l1-1.5-2-1-1 1c-1-.5-2-1.5-2.5-2.5l1-1-1-2L9 9Z',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  chat: 'M4 5h16v11H10l-4 3.5V16H4z',
  menu: 'M4 7h16M4 12h16M4 17h16',
} as const;

export function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  );
}

/** Contato no rodapé: mensagem pelo site (sempre) e WhatsApp e e-mail, se a loja tiver. */
export function Contact({ whatsapp, email, className }: { whatsapp: string | null; email: string | null; className?: string }) {
  const items: ReactNode[] = [
    <Link key="m" href="/mensagens">
      <Icon name="chat" size={16} /> Fale com a loja
    </Link>,
  ];
  if (whatsapp) {
    items.push(
      <a key="w" href={`https://wa.me/55${whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">
        <Icon name="whatsapp" size={16} /> WhatsApp
      </a>,
    );
  }
  if (email) {
    items.push(
      <a key="e" href={`mailto:${email}`}>
        <Icon name="mail" size={16} /> {email}
      </a>,
    );
  }
  return <div className={className}>{items}</div>;
}

/** Faixa de aviso do topo (some se o texto estiver vazio). */
export function Announcement({ text, className }: { text: string; className?: string }) {
  return text ? (
    <div className={className} data-edit="announcement">
      {text}
    </div>
  ) : null;
}


/** Endereço do catálogo com filtros (parâmetros em português, como o cliente vê na barra). */
export function catalogHref(q: { categoria?: string | null; busca?: string | null; ordem?: string | null; pagina?: number | null } = {}) {
  const p = new URLSearchParams();
  if (q.categoria) p.set('categoria', q.categoria);
  if (q.busca) p.set('busca', q.busca);
  if (q.ordem && q.ordem !== 'featured') p.set('ordem', q.ordem);
  if (q.pagina && q.pagina > 1) p.set('pagina', String(q.pagina));
  const s = p.toString();
  return s ? `/produtos?${s}` : '/produtos';
}

/** Desconto do produto em %, ou 0. */
export const discountPct = (p: { priceCents: number; compareAtPriceCents: number | null }) =>
  p.compareAtPriceCents ? Math.round((1 - p.priceCents / p.compareAtPriceCents) * 100) : 0;

/** Termos e política de privacidade no rodapé de todos os modelos. */
export function LegalLinks({ className }: { className?: string }) {
  return (
    <nav className={`sp-legal-links${className ? ` ${className}` : ''}`} aria-label="Informações legais">
      <Link href="/termos">Termos de uso</Link>
      <Link href="/privacidade">Política de privacidade</Link>
    </nav>
  );
}
