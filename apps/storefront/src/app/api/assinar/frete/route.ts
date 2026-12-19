import { forwardToApi, storeSlug } from '@/lib/storefront';

/** Frete do produto de assinatura até o CEP (entra fixo na mensalidade). */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  if (!slug) return Response.json({ message: 'Loja não encontrada.' }, { status: 404 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return Response.json({ message: 'Pedido inválido.' }, { status: 422 });
  const res = await forwardToApi(slug, 'subscriptions/shipping', { method: 'POST', body });
  return Response.json(res.body, { status: res.status });
}
