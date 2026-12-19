import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { currentCustomer, loadAccountOrders, loadAccountSubscriptions, loadConversations, withLoja } from '@/lib/account';
import { loadShell, one, storeSlug } from '@/lib/storefront';
import { AccountView } from '@/store/AccountView';
import { StoreMissing } from '@/store/Missing';
import { StoreFrame } from '@/themes/StoreHome';

/** Minha conta: dados, assinaturas, pedidos feitos com a conta, sair e excluir. */
export default function Page({ searchParams }: PageProps<'/conta'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Conta searchParams={searchParams} />
    </Suspense>
  );
}

async function Conta({ searchParams }: { searchParams: PageProps<'/conta'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const shell = slug ? await loadShell(slug) : null;
  if (!shell) return <StoreMissing slug={slug} host={h.get('host')} path="/conta" />;
  const account = await currentCustomer(shell.store.slug);
  if (!account) redirect(withLoja('/entrar?volta=/conta', one(q.loja)));
  const [orders, subscriptions, conversations] = await Promise.all([
    loadAccountOrders(shell.store.slug),
    loadAccountSubscriptions(shell.store.slug),
    loadConversations(shell.store.slug),
  ]);
  const chats = { total: conversations.length, unread: conversations.filter((c) => c.unread > 0).length };
  return (
    <StoreFrame shell={shell} intro={false}>
      <title>{`Minha conta | ${shell.store.name}`}</title>
      <meta name="robots" content="noindex" />
      <AccountView slug={shell.store.slug} account={account} orders={orders} subscriptions={subscriptions} chats={chats} />
    </StoreFrame>
  );
}
