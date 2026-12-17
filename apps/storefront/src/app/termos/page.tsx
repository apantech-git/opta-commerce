import { headers } from 'next/headers';
import { Suspense } from 'react';
import { loadAccountInfo } from '@/lib/account';
import { loadShell, storeSlug } from '@/lib/storefront';
import { TermsView } from '@/store/LegalView';
import { StoreMissing } from '@/store/Missing';
import { StoreFrame } from '@/themes/StoreHome';

/** Termos de uso da loja (o cliente aceita ao criar a conta). */
export default function Page({ searchParams }: PageProps<'/termos'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Legal searchParams={searchParams} />
    </Suspense>
  );
}

async function Legal({ searchParams }: { searchParams: PageProps<'/termos'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const [shell, info] = slug ? await Promise.all([loadShell(slug), loadAccountInfo(slug)]) : [null, null];
  if (!shell || !info) return <StoreMissing slug={slug} host={h.get('host')} path="/termos" />;
  return (
    <StoreFrame shell={shell} intro={false}>
      <title>{`Termos de uso | ${shell.store.name}`}</title>
      <TermsView store={info.store} />
    </StoreFrame>
  );
}
