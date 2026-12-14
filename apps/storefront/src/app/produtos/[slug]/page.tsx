import { headers } from 'next/headers';
import { Suspense } from 'react';
import { loadProduct, loadShell, storeSlug } from '@/lib/storefront';
import { PageMissing, StoreMissing } from '@/store/Missing';
import { ProductView } from '@/store/ProductView';
import { StoreFrame } from '@/themes/StoreHome';

/** Página do produto. */
export default function Page({ params, searchParams }: PageProps<'/produtos/[slug]'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Product params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Product({ params, searchParams }: Pick<PageProps<'/produtos/[slug]'>, 'params' | 'searchParams'>) {
  const [h, { slug: product }, q] = await Promise.all([headers(), params, searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  if (!slug) return <StoreMissing />;
  const data = await loadProduct(slug, product);
  if (!data) {
    const shell = await loadShell(slug);
    if (!shell) return <StoreMissing slug={slug} host={h.get('host')} path={`/produtos/${encodeURIComponent(product)}`} />;
    return <PageMissing shell={shell} title="Produto não encontrado" text="Ele pode ter esgotado de vez ou saído da loja." />;
  }
  const p = data.product;
  return (
    <StoreFrame shell={data} nav={{ current: p.categories[0]?.slug }}>
      <title>{`${p.seo.title || p.name} | ${data.store.name}`}</title>
      {(p.seo.description || p.description) && <meta name="description" content={(p.seo.description || p.description).slice(0, 160)} />}
      <ProductView data={data} />
    </StoreFrame>
  );
}
