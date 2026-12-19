import Link from 'next/link';
import type { StorefrontData, StoreProduct, StoreShell } from '@/lib/storefront';
import { CartLink } from './client';
import { biggestDiscount, catalogHref, Contact, discountPct, Icon, LegalLinks, Logo, price, ProductImage, productHref, variantsLabel } from './parts';

/**
 * Impacto: banner na cor forte com uma forma orgânica atrás do produto, título
 * grosso, selo de oferta e cartões de produto apoiados em blocos coloridos.
 */

export function ImHeader({ shell }: { shell: StoreShell }) {
  const { store, appearance: a, categories } = shell;
  return (
    <header className="im-head">
      <Logo name={store.name} url={a.logoUrl} className="im-logo" onPrimary={a.colors.primary} />
      <nav className="im-nav" aria-label="Categorias">
        <Link href="/produtos">Tudo</Link>
        {categories.slice(0, 4).map((c) => (
          <Link key={c.id} href={catalogHref({ categoria: c.slug })}>
            {c.name}
          </Link>
        ))}
      </nav>
      <div className="im-tools">
        <form className="im-search" action="/produtos" role="search">
          <Icon name="search" size={16} />
          <input type="search" name="busca" placeholder="Buscar" aria-label="Buscar produtos" />
        </form>
        <Link href="/conta" className="im-bag" aria-label="Minha conta">
          <Icon name="user" />
        </Link>
        <CartLink slug={store.slug} className="im-bag">
          <Icon name="bag" />
        </CartLink>
      </div>
    </header>
  );
}

/** Cabeçalho das páginas internas: a mesma barra, sobre uma faixa da cor principal. */
export function ImTop({ shell }: { shell: StoreShell }) {
  return (
    <div className="im-top">
      <ImHeader shell={shell} />
    </div>
  );
}

export function ImFooter({ shell }: { shell: StoreShell }) {
  const { store, appearance: a } = shell;
  return (
    <footer className="im-foot">
      <div>
        <Logo name={store.name} url={a.logoUrl} className="im-logo im-logo-foot" onPrimary={a.colors.primary} />
        <p data-edit="about">{a.texts.about}</p>
      </div>
      <Contact whatsapp={store.whatsapp} email={store.email} className="im-contact" />
      <LegalLinks />
    </footer>
  );
}

export function ImCard({ p }: { p: StoreProduct }) {
  const pct = discountPct(p);
  return (
    <Link href={productHref(p)} className="im-card">
      <ProductImage p={p} className="im-card-img" />
      {pct > 0 && <span className="im-tag">−{pct}%</span>}
      {!p.inStock && <span className="im-tag im-tag-out">Esgotado</span>}
      <span className="im-card-name">{p.name}</span>
      <span className="im-card-row">
        <span className="im-price">
          {p.compareAtPriceCents && <s>{price(p.compareAtPriceCents)}</s>}
          {price(p.priceCents)}
          {p.subscription && <span className="sp-per">/mês</span>}
        </span>
        <small>{variantsLabel(p)}</small>
      </span>
    </Link>
  );
}

export function ImpactoHome({ data }: { data: StorefrontData }) {
  const { appearance: a, products, categories } = data;
  const t = a.texts;
  const heroImage = a.bannerUrl ?? products.find((p) => p.image)?.image ?? null;
  const off = biggestDiscount(products);
  const shelf = products.slice(0, 8);
  // Faixa de categorias: até 3 cartões grandes, cada um com a foto de um produto dela.
  const cats = categories.slice(0, 3);

  return (
    <div className="im">
      <section className="im-hero">
        <svg className="im-blob" viewBox="0 0 600 600" aria-hidden="true">
          <path d="M421 61c71 41 133 116 128 193-5 78-77 158-152 213-75 55-154 86-221 60C109 501 53 418 44 337 35 256 72 177 132 120 192 63 350 20 421 61Z" />
        </svg>
        <ImHeader shell={data} />

        <div className="im-hero-body">
          <div className="im-hero-copy">
            {t.heroEyebrow && <p className="im-eyebrow" data-edit="heroEyebrow">{t.heroEyebrow}</p>}
            <h1 data-edit="heroTitle">{t.heroTitle}</h1>
            {t.heroSubtitle && <p className="im-sub" data-edit="heroSubtitle">{t.heroSubtitle}</p>}
            <a href="#vitrine" className="im-cta" data-edit="heroCta">
              {t.heroCta}
            </a>
          </div>
          <div className="im-hero-art">
            {heroImage && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={heroImage} alt="" />
            )}
            {off >= 5 && (
              <span className="im-badge">
                <small>até</small>
                <strong>{off}%</strong>
                <small>off</small>
              </span>
            )}
          </div>
        </div>
      </section>

      {t.announcement && (
        <div className="im-band">
          <p data-edit="announcement">{t.announcement}</p>
        </div>
      )}

      {cats.length > 1 && (
        <section className="im-cats wrap" aria-label="Categorias">
          {cats.map((c, i) => (
            <Link key={c.id} href={catalogHref({ categoria: c.slug })} className="im-cat" data-tone={i % 3}>
              <span className="im-cat-card">
                {c.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.image} alt="" loading="lazy" />
                ) : (
                  <span className="ph-empty">{c.name.charAt(0)}</span>
                )}
                <span className="im-cat-arrow">
                  <Icon name="right" size={18} />
                </span>
              </span>
              <span className="im-cat-name">{c.name}</span>
            </Link>
          ))}
        </section>
      )}

      <section className="im-shelf wrap" id="vitrine">
        <div className="im-shelf-head">
          <h2 data-edit="featuredTitle">{t.featuredTitle}</h2>
          <Link href="/produtos">Ver todos</Link>
        </div>
        {shelf.length ? (
          <ul className="im-grid">
            {shelf.map((p) => (
              <li key={p.id}>
                <ImCard p={p} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="im-empty">Os produtos aparecem aqui assim que forem publicados no painel.</p>
        )}
      </section>

      <ImFooter shell={data} />
    </div>
  );
}
