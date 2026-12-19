import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { currentCustomer, withLoja } from '@/lib/account';
import { checkoutAvailable, loadProduct, loadShell, one, storeSlug } from '@/lib/storefront';
import { PageMissing, StoreMissing } from '@/store/Missing';
import { SubscribeView } from '@/store/SubscribeView';
import { StoreFrame } from '@/themes/StoreHome';

/** Assinatura mensal de um produto: dados, entrega (frete fixo na mensalidade), cartão e aceite. Só com conta. */
export default function Page({ params, searchParams }: PageProps<'/assinar/[slug]'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Subscribe params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Subscribe({ params, searchParams }: Pick<PageProps<'/assinar/[slug]'>, 'params' | 'searchParams'>) {
  const [h, { slug: product }, q] = await Promise.all([headers(), params, searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  if (!slug) return <StoreMissing />;
  const data = await loadProduct(slug, product);
  if (!data || !data.product.subscription) {
    const shell = await loadShell(slug);
    if (!shell) return <StoreMissing slug={slug} host={h.get('host')} path={`/assinar/${encodeURIComponent(product)}`} />;
    return <PageMissing shell={shell} title="Assinatura não encontrada" text="Este produto não está mais disponível por assinatura." />;
  }
  const back = `/assinar/${encodeURIComponent(product)}${one(q.v) ? `?v=${encodeURIComponent(one(q.v)!)}` : ''}`;
  const [available, account] = await Promise.all([checkoutAvailable(slug), currentCustomer(slug)]);
  if (available && !account) redirect(withLoja(`/entrar?volta=${encodeURIComponent(back)}`, one(q.loja)));
  return (
    <StoreFrame shell={data} intro={false}>
      <title>{`Assinar ${data.product.name} | ${data.store.name}`}</title>
      <meta name="robots" content="noindex" />
      <SubscribeView
        slug={data.store.slug}
        product={data.product}
        variantId={one(q.v) ?? null}
        available={available}
        account={account}
        contact={{ whatsapp: data.store.whatsapp, email: data.store.email }}
      />
    </StoreFrame>
  );
}
