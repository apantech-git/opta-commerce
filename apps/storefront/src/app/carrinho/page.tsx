import { headers } from 'next/headers';
import { Suspense } from 'react';
import { loadShell, storeSlug } from '@/lib/storefront';
import { CartView } from '@/store/CartView';
import { StoreMissing } from '@/store/Missing';
import { StoreFrame } from '@/themes/StoreHome';

/** Sacola do cliente. */
export default function Page({ searchParams }: PageProps<'/carrinho'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Cart searchParams={searchParams} />
    </Suspense>
  );
}

async function Cart({ searchParams }: { searchParams: PageProps<'/carrinho'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const shell = slug ? await loadShell(slug) : null;
  if (!shell) return <StoreMissing slug={slug} host={h.get('host')} path="/carrinho" />;
  return (
    <StoreFrame shell={shell}>
      <title>{`Sacola | ${shell.store.name}`}</title>
      <meta name="robots" content="noindex" />
      <CartView slug={shell.store.slug} />
    </StoreFrame>
  );
}
