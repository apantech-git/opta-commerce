import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { currentCustomer, loadConversation, withLoja } from '@/lib/account';
import { loadShell, one, storeSlug } from '@/lib/storefront';
import { ThreadView } from '@/store/MessagesView';
import { StoreMissing } from '@/store/Missing';
import { StoreFrame } from '@/themes/StoreHome';

/** Uma conversa com a loja (o link do e-mail de resposta abre aqui). */
export default function Page({ params, searchParams }: PageProps<'/mensagens/[id]'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Conversa params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Conversa({ params, searchParams }: { params: PageProps<'/mensagens/[id]'>['params']; searchParams: PageProps<'/mensagens/[id]'>['searchParams'] }) {
  const [h, { id }, q] = await Promise.all([headers(), params, searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const shell = slug ? await loadShell(slug) : null;
  if (!shell) return <StoreMissing slug={slug} host={h.get('host')} path={`/mensagens/${id}`} />;
  const account = await currentCustomer(shell.store.slug);
  if (!account) redirect(withLoja(`/entrar?volta=${encodeURIComponent(`/mensagens/${id}`)}`, one(q.loja)));
  const thread = await loadConversation(shell.store.slug, id);
  if (!thread) redirect(withLoja('/mensagens', one(q.loja)));
  return (
    <StoreFrame shell={shell} intro={false}>
      <title>{`${thread.conversation.subject} | ${shell.store.name}`}</title>
      <meta name="robots" content="noindex" />
      <ThreadView slug={shell.store.slug} storeName={shell.store.name} initial={thread} />
    </StoreFrame>
  );
}
