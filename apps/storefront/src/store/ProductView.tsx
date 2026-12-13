import Link from 'next/link';
import type { ProductData } from '@/lib/storefront';
import { catalogHref } from '@/themes/parts';
import { themeOf } from '@/themes/StoreHome';
import { Gallery, ProductBuy } from './ProductBuy';

/** Texto da descrição: parágrafos separados por linha em branco. */
function Description({ text }: { text: string }) {
  const paras = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paras.length) return null;
  return (
    <div className="sp-desc">
      <h2>Sobre o produto</h2>
      {paras.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </div>
  );
}

/** Página do produto: fotos, opções, quantidade, sacola, descrição e parecidos. */
export function ProductView({ data }: { data: ProductData }) {
  const { Card } = themeOf(data);
  const { product: p, related, store } = data;
  const cat = p.categories[0];

  return (
    <>
      <nav className="sp-crumbs" aria-label="Você está em">
        <Link href="/">Início</Link>
        <span aria-hidden="true">/</span>
        {cat ? <Link href={catalogHref({ categoria: cat.slug })}>{cat.name}</Link> : <Link href="/produtos">Produtos</Link>}
        <span aria-hidden="true">/</span>
        <span aria-current="page">{p.name}</span>
      </nav>

      <div className="sp-product">
        <Gallery images={p.images} name={p.name} />
        <div className="sp-info">
          <h1>{p.name}</h1>
          <ProductBuy product={p} slug={store.slug} whatsapp={store.whatsapp} />
          <Description text={p.description} />
        </div>
      </div>

      {related.length > 0 && (
        <section className="sp-related">
          <h2>Você também pode gostar</h2>
          <ul className="sp-grid">
            {related.map((r) => (
              <li key={r.id}>
                <Card p={r} slug={store.slug} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
