import { accountApi, sessionToken } from '@/lib/account';
import { storeSlug } from '@/lib/storefront';

/** Nova conversa com a loja (cliente logado). */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  if (!slug) return Response.json({ message: 'Loja não encontrada.' }, { status: 404 });
  const session = await sessionToken();
  if (!session) return Response.json({ message: 'Entre na sua conta para mandar mensagens.' }, { status: 401 });
  const body = await request.json().catch(() => null);
  const res = await accountApi(slug, 'conversations', { method: 'POST', body, session });
  return Response.json(res.body, { status: res.status });
}
