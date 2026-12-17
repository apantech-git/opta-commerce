import { accountApi, type OpenedSession, saveSession } from '@/lib/account';
import { storeSlug } from '@/lib/storefront';

/** Cria a conta que veio do Google/Facebook, depois do aceite dos termos. */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  if (!slug) return Response.json({ message: 'Loja não encontrada.' }, { status: 404 });
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const res = await accountApi(slug, 'social/complete', {
    method: 'POST',
    body: { ticket: b?.ticket, acceptTerms: b?.acceptTerms, marketingOptIn: b?.marketingOptIn === true },
  });
  if (res.status !== 201) return Response.json(res.body, { status: res.status });
  await saveSession(res.body as OpenedSession);
  return Response.json({ ok: true });
}
