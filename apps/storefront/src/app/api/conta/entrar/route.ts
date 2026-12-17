import { accountApi, clientIp, type OpenedSession, saveSession } from '@/lib/account';
import { storeSlug } from '@/lib/storefront';

/** Login por e-mail e senha: a sessão vai para o cookie da loja, nunca para o navegador ler. */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  if (!slug) return Response.json({ message: 'Loja não encontrada.' }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
  const res = await accountApi(slug, 'login', {
    method: 'POST',
    body: { email: body?.email, password: body?.password },
    ip: clientIp(request),
  });
  if (res.status !== 200) return Response.json(res.body, { status: res.status });
  await saveSession(res.body as OpenedSession);
  return Response.json({ ok: true });
}
