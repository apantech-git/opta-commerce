import { accountApi, sessionToken } from '@/lib/account';
import { storeSlug } from '@/lib/storefront';

/** A cliente cancela a assinatura em Minha conta: vale na hora. */
export async function POST(request: Request, { params }: RouteContext<'/api/assinaturas/[id]/cancelar'>) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  if (!slug) return Response.json({ message: 'Loja não encontrada.' }, { status: 404 });
  const { id } = await params;
  if (!/^[a-f\d]{24}$/i.test(id)) return Response.json({ message: 'Assinatura não encontrada.' }, { status: 404 });
  const session = await sessionToken();
  if (!session) return Response.json({ message: 'Entre na sua conta para continuar.' }, { status: 401 });
  const res = await accountApi(slug, `subscriptions/${id}/cancel`, { method: 'POST', session });
  return Response.json(res.body, { status: res.status });
}
