import { accountApi, type OpenedSession, safeNext, saveSession, seeOther, withLoja } from '@/lib/account';
import { storeSlug } from '@/lib/storefront';

/** Volta do Google/Facebook com conta que já existe: troca o código pela sessão e segue para onde o cliente ia. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const loja = url.searchParams.get('loja');
  const slug = storeSlug(request.headers.get('host'), loja ?? undefined);
  const next = safeNext(url.searchParams.get('volta'));
  const code = url.searchParams.get('codigo') ?? '';
  const res = slug && /^[\w-]{20,64}$/.test(code) ? await accountApi(slug, 'social/redeem', { method: 'POST', body: { code } }) : null;
  if (res?.status !== 200) {
    return seeOther(withLoja(`/entrar?erro=expirou&volta=${encodeURIComponent(next)}`, loja));
  }
  await saveSession(res.body as OpenedSession);
  return seeOther(withLoja(next, loja));
}
