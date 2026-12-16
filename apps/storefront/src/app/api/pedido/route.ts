import { forwardToApi, storeSlug } from '@/lib/storefront';

/** Situação do pedido para a página do cliente (que consulta de tempos em tempos enquanto espera o pagamento). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  const id = url.searchParams.get('id') ?? '';
  const token = url.searchParams.get('t') ?? '';
  if (!slug || !/^[a-f0-9]{24}$/.test(id) || !/^[\w-]{1,64}$/.test(token)) {
    return Response.json({ message: 'Pedido não encontrado.' }, { status: 404 });
  }
  const res = await forwardToApi(slug, `orders/${id}?t=${encodeURIComponent(token)}`, { method: 'GET' });
  return Response.json(res.body, { status: res.status, headers: { 'cache-control': 'no-store' } });
}
