import Link from 'next/link';
import type { StorefrontData, StoreProduct, StoreShell } from '@/lib/storefront';
import { CartLink } from './client';
import { Announcement, catalogHref, Contact, Icon, LegalLinks, Logo, price, ProductImage, productHref, variantsLabel } from './parts';

/**
 * Atelier: tela dividida como um catálogo de coleção. A marca fica parada à
 * esquerda, na cor principal, enquanto as fotos passam à direita em duas
 * colunas desencontradas. As coleções aparecem depois como um índice.
 */

export function AtHeader({ shell }: { shell: StoreShell }) {
  const { store, appearance: a, categories } = shell;
  return (
    <>
      <Announcement text={a.texts.announcement} className="at-note" />
      <header className="at-head">
        <nav className="at-nav" aria-label="Categorias">
          <Link href="/produtos">Coleção</Link>
          {categories.slice(0, 3).map((c) => (
            <Link key={c.id} href={catalogHref({ categoria: c.slug })}>
              {c.name}
            </Link>
          ))}
        </nav>
        <Logo name={store.name} url={a.logoUrl} className="at-logo" />
        <div className="at-tools">
          <Link href="/produtos#busca">Buscar</Link>
          <Link href="/conta">Conta</Link>
          <CartLink slug={store.slug} inline countClassName="at-count">
            Sacola
          </CartLink>
        </div>
      </header>
    </>
  );
}

export function AtFooter({ shell }: { shell: StoreShell }) {
  const { store, appearance: a, categories } = shell;
  return (
    <footer className="at-foot">
      <div className="at-foot-inner wrap">
        <div className="at-foot-brand">
          <p className="at-foot-name">{store.name}</p>
          <p data-edit="about">{a.texts.about}</p>
        </div>
        <div className="at-foot-links">
          <Link href="/produtos">Toda a coleção</Link>
          {categories.map((c) => (
            <Link key={c.id} href={catalogHref({ categoria: c.slug })}>
              {c.name}
            </Link>
          ))}
        </div>
        <Contact whatsapp={store.whatsapp} email={store.email} className="at-contact" />
      </div>
      <LegalLinks className="wrap" />
    </footer>
  );
}

export function AtCard({ p }: { p: StoreProduct }) {
  return (
    <Link href={productHref(p)} className="at-card">
      <ProductImage p={p} className="at-card-img" />
      <span className="at-card-line">
        <span className="at-card-name">{p.name}</span>
        <span className="at-price">
          {p.compareAtPriceCents && <s>{price(p.compareAtPriceCents)}</s>}
          {price(p.priceCents)}
          {p.subscription && <span className="sp-per">/mês</span>}
        </span>
      </span>
      <small>{p.inStock ? variantsLabel(p) : 'Esgotado'}</small>
    </Link>
  );
}

export function AtelierHome({ data }: { data: StorefrontData }) {
  const { appearance: a, products, categories } = data;
  const t = a.texts;
  const cover = a.bannerUrl ?? null;
  const flow = products.slice(0, 8);

  return (
    <div className="at">
      <AtHeader shell={data} />

      <div className="at-split">
        <aside className="at-panel">
          <div className="at-panel-copy">
            {t.heroEyebrow && <p className="at-eyebrow" data-edit="heroEyebrow">{t.heroEyebrow}</p>}
            <h1 data-edit="heroTitle">{t.heroTitle}</h1>
            {t.heroSubtitle && <p className="at-sub" data-edit="heroSubtitle">{t.heroSubtitle}</p>}
            <a href="#colecao" className="at-cta" data-edit="heroCta">
              {t.heroCta} <Icon name="right" size={18} />
            </a>
          </div>
          {t.about && <p className="at-panel-about" data-edit="about">{t.about}</p>}
        </aside>

        <div className="at-flow" id="colecao">
          {cover && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cover} alt="" className="at-cover" />
          )}
          <div className="at-flow-head">
            <h2 data-edit="featuredTitle">{t.featuredTitle}</h2>
            <Link href="/produtos">Ver tudo</Link>
          </div>
          {flow.length ? (
            <ul className="at-grid">
              {flow.map((p) => (
                <li key={p.id}>
                  <AtCard p={p} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="at-empty">Os produtos aparecem aqui assim que forem publicados no painel.</p>
          )}
        </div>
      </div>

      {categories.length > 0 && (
        <section className="at-index wrap" aria-label="Coleções">
          {categories.map((c) => (
            <Link key={c.id} href={catalogHref({ categoria: c.slug })} className="at-index-row">
              <span className="at-index-name">{c.name}</span>
              <span className="at-index-count">
                {c.count} {c.count === 1 ? 'peça' : 'peças'}
              </span>
              {c.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.image} alt="" loading="lazy" className="at-index-img" />
              )}
            </Link>
          ))}
        </section>
      )}

      <AtFooter shell={data} />
    </div>
  );
}
