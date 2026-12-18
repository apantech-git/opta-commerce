import { accountApi, isConversationId, sessionToken } from '@/lib/account';
import { storeSlug } from '@/lib/storefront';

async function target(request: Request, params: Promise<{ id: string }>) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  const { id } = await params;
  const session = await sessionToken();
  return { slug, id, session };
}

/** Conversa atualizada (a página consulta de tempos em tempos). */
export async function GET(request: Request, { params }: RouteContext<'/api/mensagens/[id]'>) {
  const { slug, id, session } = await target(request, params);
  if (!slug || !isConversationId(id)) return Response.json({ message: 'Conversa não encontrada.' }, { status: 404 });
  if (!session) return Response.json({ message: 'Entre na sua conta.' }, { status: 401 });
  const res = await accountApi(slug, `conversations/${id}`, { session });
  return Response.json(res.body, { status: res.status, headers: { 'cache-control': 'no-store' } });
}

/** Resposta do cliente. */
export async function POST(request: Request, { params }: RouteContext<'/api/mensagens/[id]'>) {
  const { slug, id, session } = await target(request, params);
  if (!slug || !isConversationId(id)) return Response.json({ message: 'Conversa não encontrada.' }, { status: 404 });
  if (!session) return Response.json({ message: 'Entre na sua conta para responder.' }, { status: 401 });
  const body = await request.json().catch(() => null);
  const res = await accountApi(slug, `conversations/${id}/messages`, { method: 'POST', body, session });
  return Response.json(res.body, { status: res.status });
}
