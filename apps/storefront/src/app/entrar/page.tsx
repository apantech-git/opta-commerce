import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { currentCustomer, loadAccountInfo, safeNext, withLoja } from '@/lib/account';
import { loadShell, one, storeSlug } from '@/lib/storefront';
import { AuthView } from '@/store/AuthView';
import { StoreMissing } from '@/store/Missing';
import { StoreFrame } from '@/themes/StoreHome';

/** Mensagens da volta do Google/Facebook (`?erro=`). */
const ERRORS: Record<string, string> = {
  cancelado: 'O login foi cancelado. Tente de novo ou use outra forma de entrar.',
  'sem-email': 'Sua conta não informou um e-mail confirmado. Use outra forma de entrar.',
  falhou: 'Não foi possível entrar agora. Tente de novo em instantes.',
  expirou: 'O login expirou. Tente de novo.',
  indisponivel: 'Essa forma de entrar não está disponível nesta loja.',
};

/** Entrar ou criar conta na loja. */
export default function Page({ searchParams }: PageProps<'/entrar'>) {
  return (
    <Suspense fallback={<div className="shell" aria-busy="true" />}>
      <Entrar searchParams={searchParams} />
    </Suspense>
  );
}

async function Entrar({ searchParams }: { searchParams: PageProps<'/entrar'>['searchParams'] }) {
  const [h, q] = await Promise.all([headers(), searchParams]);
  const slug = storeSlug(h.get('host'), q.loja);
  const shell = slug ? await loadShell(slug) : null;
  if (!shell) return <StoreMissing slug={slug} host={h.get('host')} path="/entrar" />;
  const next = safeNext(one(q.volta));
  const [info, account] = await Promise.all([loadAccountInfo(shell.store.slug), currentCustomer(shell.store.slug)]);
  if (account) redirect(withLoja(next, one(q.loja)));
  return (
    <StoreFrame shell={shell} intro={false}>
      <title>{`Entrar | ${shell.store.name}`}</title>
      <meta name="robots" content="noindex" />
      <AuthView
        slug={shell.store.slug}
        providers={info?.providers ?? []}
        next={next}
        initialMode={one(q.modo) === 'cadastro' ? 'signup' : 'login'}
        error={ERRORS[one(q.erro) ?? ''] ?? null}
        checkout={next === '/finalizar'}
        contact={{ whatsapp: shell.store.whatsapp, email: shell.store.email }}
      />
    </StoreFrame>
  );
}
