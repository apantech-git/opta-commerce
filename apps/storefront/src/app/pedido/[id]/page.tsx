import { headers } from 'next/headers';
import { Suspense } from 'react';
import { loadShell, one, storeSlug } from '@/lib/storefront';
import { StoreMissing } from '@/store/Missing';
import { OrderView } from '@/store/OrderView';
import { StoreFrame } from '@/themes/StoreHome';

/** Página do pedido do cliente: pagamento (Pix ou cartão) e o andamento depois. O link leva um código. */
export default function Page({ params, searchParams }: PageProps<'/pedido/[id]'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Order params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Order({ params, searchParams }: Pick<PageProps<'/pedido/[id]'>, 'params' | 'searchParams'>) {
  const [h, { id }, q] = await Promise.all([headers(), params, searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const shell = slug ? await loadShell(slug) : null;
  if (!shell) return <StoreMissing slug={slug} host={h.get('host')} path={`/pedido/${encodeURIComponent(id)}`} />;
  return (
    <StoreFrame shell={shell} intro={false}>
      <title>{`Seu pedido | ${shell.store.name}`}</title>
      <meta name="robots" content="noindex" />
      <meta name="referrer" content="no-referrer" />
      <OrderView slug={shell.store.slug} id={id} token={one(q.t) ?? ''} />
    </StoreFrame>
  );
}
