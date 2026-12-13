import Link from 'next/link';
import type { CatalogData, Sort } from '@/lib/storefront';
import { SortSelect } from '@/themes/client';
import { catalogHref } from '@/themes/parts';
import { themeOf } from '@/themes/StoreHome';

const SORT_LABELS: { value: Sort; label: string }[] = [
  { value: 'featured', label: 'Destaques' },
  { value: 'newest', label: 'Novidades' },
  { value: 'price-asc', label: 'Menor preço' },
  { value: 'price-desc', label: 'Maior preço' },
];

/** Catálogo: categorias, busca, ordem e a grade com o cartão do modelo da loja. */
export function CatalogView({ data }: { data: CatalogData }) {
  const { Card } = themeOf(data);
  const { category, query, sort, page, pages, total, products, categories, store } = data;
  const keep = { categoria: category?.slug, busca: query, ordem: sort };
  const title = query ? `Resultados para “${query}”` : (category?.name ?? 'Todos os produtos');

  return (
    <>
      <nav className="sp-crumbs" aria-label="Você está em">
        <Link href="/">Início</Link>
        <span aria-hidden="true">/</span>
        {category || query ? <Link href="/produtos">Produtos</Link> : <span aria-current="page">Produtos</span>}
        {category && (
          <>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{category.name}</span>
          </>
        )}
      </nav>

      <header className="sp-page-head">
        <h1>{title}</h1>
        <p>
          {total} {total === 1 ? 'produto' : 'produtos'}
          {query && category ? ` em ${category.name}` : ''}
        </p>
      </header>

      <div className="sp-toolbar">
        {categories.length > 1 && (
          <nav className="sp-chips" aria-label="Categorias">
            <Link href={catalogHref({ busca: query, ordem: sort })} aria-current={!category ? 'page' : undefined}>
              Todos
            </Link>
            {categories.map((c) => (
              <Link key={c.id} href={catalogHref({ categoria: c.slug, busca: query, ordem: sort })} aria-current={category?.slug === c.slug ? 'page' : undefined}>
                {c.name}
              </Link>
            ))}
          </nav>
        )}
        <div className="sp-tools">
          <form className="sp-search" action="/produtos" role="search">
            {category && <input type="hidden" name="categoria" value={category.slug} />}
            <input id="busca" type="search" name="busca" defaultValue={query} placeholder="Buscar produtos" aria-label="Buscar produtos" />
            <button type="submit">Buscar</button>
          </form>
          <SortSelect
            className="sp-sort"
            value={sort}
            options={SORT_LABELS}
            hrefFor={Object.fromEntries(SORT_LABELS.map((s) => [s.value, catalogHref({ ...keep, ordem: s.value })]))}
          />
        </div>
      </div>

      {products.length ? (
        <ul className="sp-grid">
          {products.map((p) => (
            <li key={p.id}>
              <Card p={p} slug={store.slug} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="sp-empty">
          <h2>{query ? 'Nada encontrado com essa busca' : 'Nenhum produto aqui ainda'}</h2>
          <p>{query ? 'Confira a grafia ou tente uma palavra mais curta.' : 'Veja os outros produtos da loja.'}</p>
          <Link href="/produtos" className="sp-btn">
            Ver todos os produtos
          </Link>
        </div>
      )}

      {pages > 1 && (
        <nav className="sp-pages" aria-label="Páginas">
          {page > 1 ? <Link href={catalogHref({ ...keep, pagina: page - 1 })}>Anterior</Link> : <span />}
          <span>
            Página {page} de {pages}
          </span>
          {page < pages ? <Link href={catalogHref({ ...keep, pagina: page + 1 })}>Próxima</Link> : <span />}
        </nav>
      )}
    </>
  );
}
