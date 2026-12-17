import { accountApi, clearSession, sessionToken } from '@/lib/account';
import { storeSlug } from '@/lib/storefront';

/** Exclui a conta a pedido do cliente (LGPD). */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  if (!slug) return Response.json({ message: 'Loja não encontrada.' }, { status: 404 });
  const res = await accountApi(slug, 'me', { method: 'DELETE', session: await sessionToken() });
  if (res.status !== 204) return Response.json(res.body, { status: res.status });
  await clearSession();
  return Response.json({ ok: true });
}
