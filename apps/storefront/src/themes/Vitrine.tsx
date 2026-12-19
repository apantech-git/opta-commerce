import Link from 'next/link';
import type { StorefrontData, StoreProduct, StoreShell } from '@/lib/storefront';
import { CartLink } from './client';
import { Announcement, catalogHref, Contact, Icon, LegalLinks, Logo, price, ProductImage, productHref, variantsLabel } from './parts';

/**
 * Vitrine: banner em cartão arredondado com o nome da loja enorme e translúcido
 * atrás da foto, categorias logo no começo e produtos em cartões suaves.
 */

export function VtHeader({ shell, current }: { shell: StoreShell; current?: string }) {
  const { store, appearance: a, categories } = shell;
  return (
    <>
      <Announcement text={a.texts.announcement} className="vt-note" />
      <header className="vt-head">
        <Logo name={store.name} url={a.logoUrl} className="vt-logo" />
        <nav className="vt-nav" aria-label="Categorias">
          <Link href="/" aria-current={current === 'home' ? 'page' : undefined}>
            Início
          </Link>
          {categories.slice(0, 4).map((c) => (
            <Link key={c.id} href={catalogHref({ categoria: c.slug })} aria-current={current === c.slug ? 'page' : undefined}>
              {c.name}
            </Link>
          ))}
        </nav>
        <div className="vt-tools">
          <Link href="/produtos#busca" aria-label="Buscar">
            <Icon name="search" />
          </Link>
          <Link href="/conta" aria-label="Minha conta">
            <Icon name="user" />
          </Link>
          <CartLink slug={store.slug} className="vt-bag">
            <Icon name="bag" />
          </CartLink>
        </div>
      </header>
    </>
  );
}

export function VtFooter({ shell }: { shell: StoreShell }) {
  const { store, appearance: a } = shell;
  return (
    <footer className="vt-foot">
      <div className="vt-foot-brand">
        <Logo name={store.name} url={a.logoUrl} className="vt-logo" onPrimary={a.colors.primary} />
        <p data-edit="about">{a.texts.about}</p>
      </div>
      <Contact whatsapp={store.whatsapp} email={store.email} className="vt-contact" />
      <LegalLinks />
    </footer>
  );
}

export function VtCard({ p }: { p: StoreProduct }) {
  return (
    <Link href={productHref(p)} className="vt-card">
      <ProductImage p={p} className="vt-card-img" />
      <span className="vt-card-body">
        <span className="vt-card-name">{p.name}</span>
        <small>{p.inStock ? variantsLabel(p) || 'Disponível' : 'Esgotado'}</small>
        <span className="vt-price">
          {price(p.priceCents)}
          {p.subscription && <span className="sp-per">/mês</span>}
          {p.compareAtPriceCents && <s>{price(p.compareAtPriceCents)}</s>}
        </span>
      </span>
    </Link>
  );
}

export function VitrineHome({ data }: { data: StorefrontData }) {
  const { store, appearance: a, products, categories } = data;
  const t = a.texts;
  const lead = products.find((p) => p.image) ?? null;
  const heroImage = a.bannerUrl ?? lead?.image ?? null;
  const from = products.length ? Math.min(...products.map((p) => p.priceCents)) : null;

  return (
    <div className="vt">
      <VtHeader shell={data} current="home" />

      <section className="vt-hero">
        <p className="vt-hero-word" aria-hidden="true">
          {store.name}
        </p>
        {heroImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={heroImage} alt="" className="vt-hero-img" />
        )}
        <div className="vt-hero-top">
          {t.heroEyebrow && <p className="vt-eyebrow" data-edit="heroEyebrow">{t.heroEyebrow}</p>}
          <h1 data-edit="heroTitle">{t.heroTitle}</h1>
          {t.heroSubtitle && <p className="vt-sub" data-edit="heroSubtitle">{t.heroSubtitle}</p>}
        </div>
        <div className="vt-hero-bottom">
          {from != null && (
            <p className="vt-from">
              A partir de <strong>{price(from)}</strong>
            </p>
          )}
          <a href="#destaques" className="vt-cta" data-edit="heroCta">
            {t.heroCta} <Icon name="arrow" size={18} />
          </a>
        </div>
      </section>

      {categories.length > 1 && (
        <section className="vt-cats" aria-label="Categorias">
          {categories.slice(0, 4).map((c) => (
            <Link key={c.id} href={catalogHref({ categoria: c.slug })} className="vt-cat">
              <span className="vt-cat-top">
                <span>
                  <small>
                    {c.count} {c.count === 1 ? 'item' : 'itens'}
                  </small>
                  <strong>{c.name}</strong>
                </span>
                <span className="vt-round">
                  <Icon name="arrow" size={16} />
                </span>
              </span>
              {c.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.image} alt="" loading="lazy" />
              ) : (
                <span className="ph-empty">{c.name.charAt(0)}</span>
              )}
            </Link>
          ))}
        </section>
      )}

      <section className="vt-section" id="destaques">
        <div className="vt-section-head">
          <h2 data-edit="featuredTitle">{t.featuredTitle}</h2>
          <Link href="/produtos">Ver todos</Link>
        </div>
        {products.length ? (
          <ul className="vt-grid">
            {products.slice(0, 8).map((p) => (
              <li key={p.id}>
                <VtCard p={p} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="vt-empty">Os produtos aparecem aqui assim que forem publicados no painel.</p>
        )}
      </section>

      {categories
        .filter((c) => c.count >= 2)
        .slice(0, 2)
        .map((c) => {
          const items = products.filter((p) => p.categoryIds.includes(c.id)).slice(0, 4);
          return (
            <section key={c.id} className="vt-section" id={`cat-${c.slug}`}>
              <div className="vt-section-head">
                <h2>{c.name}</h2>
                <Link href={catalogHref({ categoria: c.slug })}>Ver todos</Link>
              </div>
              <ul className="vt-grid">
                {items.map((p) => (
                  <li key={p.id}>
                    <VtCard p={p} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

      <VtFooter shell={data} />
    </div>
  );
}
