import { accountApi, clearSession, sessionToken } from '@/lib/account';
import { storeSlug } from '@/lib/storefront';

/** Sai da conta: encerra a sessão na API e apaga o cookie. A sacola continua. */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  const session = await sessionToken();
  if (slug && session) await accountApi(slug, 'logout', { method: 'POST', session });
  await clearSession();
  return Response.json({ ok: true });
}
