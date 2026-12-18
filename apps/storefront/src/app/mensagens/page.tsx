import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { currentCustomer, loadAccountOrders, loadConversations, withLoja } from '@/lib/account';
import { loadShell, one, storeSlug } from '@/lib/storefront';
import { MessagesView } from '@/store/MessagesView';
import { StoreMissing } from '@/store/Missing';
import { StoreFrame } from '@/themes/StoreHome';

/** Fale com a loja: conversas do cliente e uma mensagem nova (precisa estar logado). */
export default function Page({ searchParams }: PageProps<'/mensagens'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Mensagens searchParams={searchParams} />
    </Suspense>
  );
}

async function Mensagens({ searchParams }: { searchParams: PageProps<'/mensagens'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const shell = slug ? await loadShell(slug) : null;
  if (!shell) return <StoreMissing slug={slug} host={h.get('host')} path="/mensagens" />;
  const account = await currentCustomer(shell.store.slug);
  const back = `/mensagens${one(q.pedido) ? `?nova=1&pedido=${encodeURIComponent(one(q.pedido)!)}` : ''}`;
  if (!account) redirect(withLoja(`/entrar?volta=${encodeURIComponent(back)}`, one(q.loja)));
  const [conversations, orders] = await Promise.all([loadConversations(shell.store.slug), loadAccountOrders(shell.store.slug)]);
  const pedido = Number(one(q.pedido));
  return (
    <StoreFrame shell={shell} intro={false}>
      <title>{`Fale com a loja | ${shell.store.name}`}</title>
      <meta name="robots" content="noindex" />
      <MessagesView
        slug={shell.store.slug}
        storeName={shell.store.name}
        email={account.email}
        conversations={conversations}
        orders={orders.map((o) => ({ number: o.number, placedAt: o.placedAt }))}
        startOpen={one(q.nova) === '1' || conversations.length === 0}
        presetOrder={Number.isInteger(pedido) && pedido > 0 ? pedido : null}
      />
    </StoreFrame>
  );
}
