import { headers } from 'next/headers';
import { Suspense } from 'react';
import { dashboardOrigin, loadCatalog, loadProduct, loadStorefront, one, storeSlug } from '@/lib/storefront';
import { type PreviewData, PreviewFrame } from './PreviewFrame';

/**
 * Prévia para o editor de aparência do Dashboard: carrega a loja publicada e
 * troca a aparência pela que o lojista está editando (via postMessage).
 * `?pagina=catalogo` ou `?pagina=produto` mostram essas páginas no lugar do início;
 * `?pagina=intro` mostra a intro repetindo por cima do início.
 */
export default function Page({ searchParams }: PageProps<'/previa'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Preview searchParams={searchParams} />
    </Suspense>
  );
}

async function load(slug: string, page: string | undefined): Promise<PreviewData | null> {
  if (page === 'catalogo') {
    const data = await loadCatalog(slug, {});
    return data && { view: 'catalog', data };
  }
  const home = await loadStorefront(slug);
  if (!home) return null;
  if (page === 'intro') return { view: 'intro', data: home };
  if (page === 'produto') {
    // O primeiro produto com foto, para a prévia mostrar a página cheia.
    const first = home.products.find((p) => p.image) ?? home.products[0];
    const data = first ? await loadProduct(slug, first.slug) : null;
    if (data) return { view: 'product', data };
  }
  return { view: 'home', data: home };
}

async function Preview({ searchParams }: { searchParams: PageProps<'/previa'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const initial = slug ? await load(slug, one(q.pagina)) : null;
  if (!initial) {
    return (
      <main className="shell">
        <p>Loja não encontrada.</p>
      </main>
    );
  }
  return (
    <>
      <meta name="robots" content="noindex" />
      <PreviewFrame initial={initial} origin={dashboardOrigin()} />
    </>
  );
}
