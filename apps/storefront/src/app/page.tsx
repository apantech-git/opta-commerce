import { headers } from 'next/headers';
import { Suspense } from 'react';
import { loadStorefront, storeSlug } from '@/lib/storefront';
import { StoreHome } from '@/themes/StoreHome';

/** Página inicial da loja do endereço acessado, no modelo que o lojista escolheu. */
export default function Page({ searchParams }: PageProps<'/'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Store searchParams={searchParams} />
    </Suspense>
  );
}

async function Store({ searchParams }: { searchParams: PageProps<'/'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const data = slug ? await loadStorefront(slug) : null;
  if (!data) {
    return (
      <main className="shell">
        <div>
          <h1>Loja não encontrada</h1>
          <p>Confira o endereço digitado.</p>
        </div>
      </main>
    );
  }
  return (
    <>
      <title>{data.store.name}</title>
      <StoreHome data={data} />
    </>
  );
}
