import { accountApi, clientIp, type OpenedSession, saveSession } from '@/lib/account';
import { storeSlug } from '@/lib/storefront';

/** Cadastro por e-mail, com o aceite dos termos e da política de privacidade. */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  if (!slug) return Response.json({ message: 'Loja não encontrada.' }, { status: 404 });
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const res = await accountApi(slug, 'signup', {
    method: 'POST',
    body: { name: b?.name, email: b?.email, password: b?.password, acceptTerms: b?.acceptTerms, marketingOptIn: b?.marketingOptIn === true },
    ip: clientIp(request),
  });
  if (res.status !== 201) return Response.json(res.body, { status: res.status });
  await saveSession(res.body as OpenedSession);
  return Response.json({ ok: true });
}
