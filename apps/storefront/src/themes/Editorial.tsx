import Link from 'next/link';
import type { StorefrontData, StoreProduct, StoreShell } from '@/lib/storefront';
import { CartLink } from './client';
import { Announcement, catalogHref, Contact, Icon, LegalLinks, Logo, price, ProductImage, productHref, variantsLabel } from './parts';

/**
 * Editorial: foto da coleção em tela cheia com o título centralizado, grade
 * limpa de produtos e o nome da loja enorme no rodapé.
 */

export function EdHeader({ shell }: { shell: StoreShell }) {
  const { store, appearance: a, categories } = shell;
  return (
    <>
      <Announcement text={a.texts.announcement} className="ed-note" />
      <header className="ed-head">
        <nav className="ed-nav" aria-label="Categorias">
          <Link href="/produtos">Tudo</Link>
          {categories.slice(0, 3).map((c) => (
            <Link key={c.id} href={catalogHref({ categoria: c.slug })}>
              {c.name}
            </Link>
          ))}
        </nav>
        <Logo name={store.name} url={a.logoUrl} className="ed-logo" />
        <div className="ed-tools">
          <Link href="/produtos#busca" aria-label="Buscar">
            <Icon name="search" />
          </Link>
          <Link href="/conta" aria-label="Minha conta">
            <Icon name="user" />
          </Link>
          <CartLink slug={store.slug} countClassName="ed-count">
            <Icon name="bag" />
          </CartLink>
        </div>
      </header>
    </>
  );
}

export function EdFooter({ shell }: { shell: StoreShell }) {
  const { store, appearance: a, categories } = shell;
  return (
    <footer className="ed-foot">
      <div className="ed-foot-cols wrap">
        <div>
          <h3>Loja</h3>
          <Link href="/produtos">Todos os produtos</Link>
          {categories.map((c) => (
            <Link key={c.id} href={catalogHref({ categoria: c.slug })}>
              {c.name}
            </Link>
          ))}
        </div>
        <div>
          <h3>Atendimento</h3>
          <Contact whatsapp={store.whatsapp} email={store.email} className="ed-contact" />
        </div>
        <p className="ed-foot-about" data-edit="about">{a.texts.about}</p>
        <LegalLinks className="ed-foot-legal" />
      </div>
      <p className="ed-wordmark" aria-hidden="true">
        {store.name}
      </p>
    </footer>
  );
}

export function EdCard({ p }: { p: StoreProduct }) {
  return (
    <Link href={productHref(p)} className="ed-card">
      <ProductImage p={p} className="ed-card-img" />
      <span className="ed-card-line">
        <span>{p.name}</span>
        <span className="ed-price">
          {p.compareAtPriceCents && <s>{price(p.compareAtPriceCents)}</s>}
          {price(p.priceCents)}
          {p.subscription && <span className="sp-per">/mês</span>}
        </span>
      </span>
      <small>{p.inStock ? variantsLabel(p) : 'Esgotado'}</small>
    </Link>
  );
}

export function EditorialHome({ data }: { data: StorefrontData }) {
  const { store, appearance: a, products, categories } = data;
  const t = a.texts;
  const arrivals = products.slice(0, 8);
  // Uma seção por categoria com pelo menos 2 produtos (uma só fica vazia demais).
  const byCategory = categories.filter((c) => c.count >= 2).slice(0, 4);
  const detail = products.filter((p) => p.image).slice(0, 3);

  return (
    <div className="ed">
      <EdHeader shell={data} />

      <section className="ed-hero" data-photo={a.bannerUrl ? '' : undefined}>
        {a.bannerUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={a.bannerUrl} alt="" className="ed-hero-img" />
        )}
        <div className="ed-hero-copy">
          {t.heroEyebrow && <p className="ed-hero-eyebrow" data-edit="heroEyebrow">{t.heroEyebrow}</p>}
          <h1 data-edit="heroTitle">{t.heroTitle}</h1>
          {t.heroSubtitle && <p className="ed-hero-sub" data-edit="heroSubtitle">{t.heroSubtitle}</p>}
          <a href="#novidades" className="ed-btn" data-edit="heroCta">
            {t.heroCta}
          </a>
        </div>
      </section>

      <section className="ed-section wrap" id="novidades">
        <div className="ed-section-head">
          <h2 data-edit="featuredTitle">{t.featuredTitle}</h2>
          <Link href="/produtos">Ver tudo</Link>
        </div>
        {arrivals.length ? (
          <ul className="ed-grid">
            {arrivals.map((p) => (
              <li key={p.id}>
                <EdCard p={p} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="ed-empty">Os produtos aparecem aqui assim que forem publicados no painel.</p>
        )}
      </section>

      {detail.length === 3 && (
        <section className="ed-detail wrap">
          <div className="ed-detail-photos">
            {detail.map((p) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={p.id} src={p.image!} alt={p.name} loading="lazy" />
            ))}
          </div>
          <div className="ed-detail-copy">
            <p className="ed-detail-label">{store.name}</p>
            <p className="ed-detail-text" data-edit="about">{t.about}</p>
          </div>
        </section>
      )}

      {byCategory.map((c) => {
        const items = products.filter((p) => p.categoryIds.includes(c.id)).slice(0, 4);
        return (
          <section key={c.id} className="ed-section wrap" id={`cat-${c.slug}`}>
            <div className="ed-section-head">
              <h2>{c.name}</h2>
              <Link href={catalogHref({ categoria: c.slug })}>
                Ver {c.count} {c.count === 1 ? 'produto' : 'produtos'}
              </Link>
            </div>
            <ul className="ed-grid">
              {items.map((p) => (
                <li key={p.id}>
                  <EdCard p={p} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <EdFooter shell={data} />
    </div>
  );
}
