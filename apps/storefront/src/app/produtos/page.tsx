import { headers } from 'next/headers';
import { Suspense } from 'react';
import { loadCatalog, loadShell, one, SORTS, type Sort, storeSlug } from '@/lib/storefront';
import { CatalogView } from '@/store/CatalogView';
import { PageMissing, StoreMissing } from '@/store/Missing';
import { StoreFrame } from '@/themes/StoreHome';

/** Catálogo da loja: `?categoria=`, `?busca=`, `?ordem=` e `?pagina=`. */
export default function Page({ searchParams }: PageProps<'/produtos'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Catalog searchParams={searchParams} />
    </Suspense>
  );
}

async function Catalog({ searchParams }: { searchParams: PageProps<'/produtos'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  if (!slug) return <StoreMissing />;
  const ordem = one(q.ordem);
  const filters = {
    category: one(q.categoria)?.slice(0, 80),
    q: one(q.busca)?.trim().slice(0, 80),
    sort: (SORTS as readonly string[]).includes(ordem ?? '') ? (ordem as Sort) : 'featured',
    page: Math.min(500, Math.max(1, Number.parseInt(one(q.pagina) ?? '1', 10) || 1)),
  } as const;
  const data = await loadCatalog(slug, filters);
  if (!data) {
    // A loja existe e a categoria não: mostra o aviso dentro da loja.
    const shell = filters.category ? await loadShell(slug) : null;
    if (!shell) return <StoreMissing />;
    return <PageMissing shell={shell} title="Categoria não encontrada" text="Ela pode ter mudado de nome ou saído da loja." />;
  }
  const title = data.query ? `Busca: ${data.query}` : (data.category?.name ?? 'Produtos');
  return (
    <StoreFrame shell={data} nav={{ current: data.category?.slug ?? 'all', query: data.query }}>
      <title>{`${title} | ${data.store.name}`}</title>
      <CatalogView data={data} />
    </StoreFrame>
  );
}
