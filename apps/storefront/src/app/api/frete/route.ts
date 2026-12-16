import { forwardToApi, storeSlug } from '@/lib/storefront';

/** Opções de entrega para o CEP do cliente, cotadas pela API com o peso dos produtos da sacola. */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  if (!slug) return Response.json({ message: 'Loja não encontrada.' }, { status: 404 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return Response.json({ message: 'Pedido inválido.' }, { status: 422 });
  const res = await forwardToApi(slug, 'shipping', { method: 'POST', body });
  return Response.json(res.body, { status: res.status });
}
