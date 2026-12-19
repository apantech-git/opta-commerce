import { headers } from 'next/headers';
import { Suspense } from 'react';
import { loadAccountInfo } from '@/lib/account';
import { loadShell, storeSlug } from '@/lib/storefront';
import { PrivacyView } from '@/store/LegalView';
import { StoreMissing } from '@/store/Missing';
import { StoreFrame } from '@/themes/StoreHome';

/** Política de privacidade da loja (o cliente aceita ao criar a conta). */
export default function Page({ searchParams }: PageProps<'/privacidade'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Legal searchParams={searchParams} />
    </Suspense>
  );
}

async function Legal({ searchParams }: { searchParams: PageProps<'/privacidade'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const [shell, info] = slug ? await Promise.all([loadShell(slug), loadAccountInfo(slug)]) : [null, null];
  if (!shell || !info) return <StoreMissing slug={slug} host={h.get('host')} path="/privacidade" />;
  return (
    <StoreFrame shell={shell} intro={false}>
      <title>{`Política de privacidade | ${shell.store.name}`}</title>
      <PrivacyView store={info.store} slug={shell.store.slug} tracking={shell.tracking ?? null} />
    </StoreFrame>
  );
}
