import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { currentCustomer, withLoja } from '@/lib/account';
import { checkoutAvailable, loadShell, one, storeSlug } from '@/lib/storefront';
import { CheckoutView } from '@/store/CheckoutView';
import { StoreMissing } from '@/store/Missing';
import { StoreFrame } from '@/themes/StoreHome';

/** Finalização da compra: dados, entrega e pagamento. Só com a conta do cliente; a sacola fica guardada enquanto ele entra. */
export default function Page({ searchParams }: PageProps<'/finalizar'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Checkout searchParams={searchParams} />
    </Suspense>
  );
}

async function Checkout({ searchParams }: { searchParams: PageProps<'/finalizar'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const shell = slug ? await loadShell(slug) : null;
  if (!shell) return <StoreMissing slug={slug} host={h.get('host')} path="/finalizar" />;
  const [available, account] = await Promise.all([checkoutAvailable(shell.store.slug), currentCustomer(shell.store.slug)]);
  if (available && !account) redirect(withLoja('/entrar?volta=/finalizar', one(q.loja)));
  return (
    <StoreFrame shell={shell} intro={false}>
      <title>{`Finalizar compra | ${shell.store.name}`}</title>
      <meta name="robots" content="noindex" />
      <CheckoutView slug={shell.store.slug} available={available} contact={{ whatsapp: shell.store.whatsapp, email: shell.store.email }} account={account} />
    </StoreFrame>
  );
}
