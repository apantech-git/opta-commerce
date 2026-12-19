import Link from 'next/link';
import type { StorefrontData, StoreProduct, StoreShell } from '@/lib/storefront';
import { CartLink, QuickAdd } from './client';
import { catalogHref, Contact, discountPct, Icon, LegalLinks, Logo, price, ProductImage, productHref, variantsLabel } from './parts';

/**
 * Mercado: feito para lojas com muitos itens. Busca grande no topo, categorias
 * sempre à mão, cartões compactos com botão de adicionar e prateleiras por
 * categoria que correm para o lado.
 */

export function MkHeader({ shell, current, query }: { shell: StoreShell; current?: string; query?: string }) {
  const { store, appearance: a, categories } = shell;
  return (
    <>
      {(a.texts.announcement || store.whatsapp) && (
        <div className="mk-top">
          <div className="mk-top-inner wrap">
            <span data-edit="announcement">{a.texts.announcement}</span>
            {store.whatsapp && (
              <a href={`https://wa.me/55${store.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">
                <Icon name="whatsapp" size={15} /> Atendimento pelo WhatsApp
              </a>
            )}
          </div>
        </div>
      )}
      <header className="mk-head">
        <div className="mk-head-inner wrap">
          <Logo name={store.name} url={a.logoUrl} className="mk-logo" />
          <form className="mk-search" action="/produtos" role="search">
            <Icon name="search" size={18} />
            <input type="search" name="busca" defaultValue={query} placeholder="O que você está procurando?" aria-label="Buscar produtos" />
            <button type="submit">Buscar</button>
          </form>
          <Link href="/conta" className="mk-bag mk-account">
            <Icon name="user" size={22} />
            <span className="mk-bag-label">Minha conta</span>
          </Link>
          <CartLink slug={store.slug} className="mk-bag" countClassName="mk-bag-count">
            <Icon name="bag" size={22} />
            <span className="mk-bag-label">Sacola</span>
          </CartLink>
        </div>
      </header>
      <nav className="mk-cats" aria-label="Categorias">
        <div className="mk-cats-inner wrap">
          <Link href="/produtos" aria-current={current === 'all' ? 'page' : undefined}>
            Todos os produtos
          </Link>
          {categories.map((c) => (
            <Link key={c.id} href={catalogHref({ categoria: c.slug })} aria-current={current === c.slug ? 'page' : undefined}>
              {c.name}
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
}

export function MkFooter({ shell }: { shell: StoreShell }) {
  const { store, appearance: a, categories } = shell;
  return (
    <footer className="mk-foot">
      <div className="mk-foot-inner wrap">
        <div>
          <Logo name={store.name} url={a.logoUrl} className="mk-logo" onPrimary={a.colors.text} />
          <p data-edit="about">{a.texts.about}</p>
        </div>
        <div className="mk-foot-col">
          <h3>Departamentos</h3>
          {categories.map((c) => (
            <Link key={c.id} href={catalogHref({ categoria: c.slug })}>
              {c.name}
            </Link>
          ))}
          <Link href="/produtos">Todos os produtos</Link>
        </div>
        <div className="mk-foot-col">
          <h3>Atendimento</h3>
          <Contact whatsapp={store.whatsapp} email={store.email} className="mk-contact" />
        </div>
      </div>
      <LegalLinks className="wrap" />
    </footer>
  );
}

export function MkCard({ p, slug }: { p: StoreProduct; slug: string }) {
  const pct = discountPct(p);
  return (
    <div className="mk-card">
      <Link href={productHref(p)} className="mk-card-link">
        <ProductImage p={p} className="mk-card-img" />
        {pct > 0 && <span className="mk-off">−{pct}%</span>}
        <span className="mk-card-name">{p.name}</span>
        <small>{variantsLabel(p) || ' '}</small>
        <span className="mk-price">
          {p.compareAtPriceCents && <s>{price(p.compareAtPriceCents)}</s>}
          <strong>{price(p.priceCents)}</strong>
          {p.subscription && <span className="sp-per">/mês</span>}
        </span>
      </Link>
      <QuickAdd slug={slug} variantId={p.variantId} href={productHref(p)} inStock={p.inStock} className="mk-add" item={{ id: p.id, name: p.name, priceCents: p.priceCents }} />
    </div>
  );
}

export function MercadoHome({ data }: { data: StorefrontData }) {
  const { store, appearance: a, products, categories } = data;
  const t = a.texts;
  const deals = [...products].sort((x, y) => discountPct(y) - discountPct(x)).filter((p) => p.image).slice(0, 2);
  const shelves = categories.filter((c) => c.count >= 2).slice(0, 4);

  return (
    <div className="mk">
      <MkHeader shell={data} current="home" />

      <section className="mk-hero wrap">
        <div className="mk-promo" data-photo={a.bannerUrl ? '' : undefined}>
          {a.bannerUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={a.bannerUrl} alt="" />
          )}
          <div className="mk-promo-copy">
            {t.heroEyebrow && <p className="mk-eyebrow" data-edit="heroEyebrow">{t.heroEyebrow}</p>}
            <h1 data-edit="heroTitle">{t.heroTitle}</h1>
            {t.heroSubtitle && <p data-edit="heroSubtitle">{t.heroSubtitle}</p>}
            <a href="#mais" className="mk-btn" data-edit="heroCta">
              {t.heroCta}
            </a>
          </div>
        </div>
        {deals.length > 0 && (
          <div className="mk-deals">
            {deals.map((p) => {
              const pct = discountPct(p);
              return (
                <Link key={p.id} href={productHref(p)} className="mk-deal">
                  <span className="mk-deal-copy">
                    <small>{pct > 0 ? `${pct}% off` : 'Em destaque'}</small>
                    <strong>{p.name}</strong>
                    <span>{price(p.priceCents)}</span>
                  </span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.image!} alt="" loading="lazy" />
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section className="mk-section wrap" id="mais">
        <div className="mk-section-head">
          <h2 data-edit="featuredTitle">{t.featuredTitle}</h2>
          <Link href="/produtos">Ver todos</Link>
        </div>
        {products.length ? (
          <ul className="mk-grid">
            {products.slice(0, 10).map((p) => (
              <li key={p.id}>
                <MkCard p={p} slug={store.slug} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mk-empty">Os produtos aparecem aqui assim que forem publicados no painel.</p>
        )}
      </section>

      {shelves.map((c) => (
        <section key={c.id} className="mk-section wrap">
          <div className="mk-section-head">
            <h2>{c.name}</h2>
            <Link href={catalogHref({ categoria: c.slug })}>Ver os {c.count}</Link>
          </div>
          <ul className="mk-shelf">
            {products
              .filter((p) => p.categoryIds.includes(c.id))
              .slice(0, 10)
              .map((p) => (
                <li key={p.id}>
                  <MkCard p={p} slug={store.slug} />
                </li>
              ))}
          </ul>
        </section>
      ))}

      <MkFooter shell={data} />
    </div>
  );
}
