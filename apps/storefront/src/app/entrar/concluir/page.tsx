import Link from 'next/link';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import { accountApi, safeNext, type SocialProvider, withLoja } from '@/lib/account';
import { loadShell, one, storeSlug } from '@/lib/storefront';
import { SocialFinish } from '@/store/AuthView';
import { StoreMissing } from '@/store/Missing';
import { StoreFrame } from '@/themes/StoreHome';

/** Conta nova pelo Google/Facebook: aceite dos termos antes de criar. */
export default function Page({ searchParams }: PageProps<'/entrar/concluir'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Concluir searchParams={searchParams} />
    </Suspense>
  );
}

async function Concluir({ searchParams }: { searchParams: PageProps<'/entrar/concluir'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const shell = slug ? await loadShell(slug) : null;
  if (!shell) return <StoreMissing slug={slug} host={h.get('host')} path="/entrar" />;
  const next = safeNext(one(q.volta));
  const ticket = one(q.ticket) ?? '';
  const res = /^[\w-]{20,64}$/.test(ticket) ? await accountApi(shell.store.slug, `social/ticket?t=${encodeURIComponent(ticket)}`) : null;
  const who = res?.status === 200 ? (res.body as { name: string; email: string; provider: SocialProvider }) : null;
  return (
    <StoreFrame shell={shell} intro={false}>
      <title>{`Criar conta | ${shell.store.name}`}</title>
      <meta name="robots" content="noindex" />
      <meta name="referrer" content="no-referrer" />
      {who ? (
        <SocialFinish slug={shell.store.slug} ticket={ticket} next={next} {...who} />
      ) : (
        <div className="sp-empty">
          <h1>O cadastro expirou</h1>
          <p>Passaram alguns minutos desde que você entrou. Tente de novo.</p>
          <Link href={withLoja(`/entrar?volta=${encodeURIComponent(next)}`, one(q.loja))} className="sp-btn">
            Entrar de novo
          </Link>
        </div>
      )}
    </StoreFrame>
  );
}
