import { priceCart, storeSlug } from '@/lib/storefront';

/**
 * Preço da sacola, pela própria loja: o navegador fala só com o endereço da
 * loja e esta rota repassa para a API, que calcula com os preços e o estoque reais.
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  if (!slug) return Response.json({ message: 'Loja não encontrada.' }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { items?: unknown } | null;
  if (!body || !Array.isArray(body.items) || body.items.length > 50) {
    return Response.json({ message: 'Sacola inválida.' }, { status: 422 });
  }
  const res = await priceCart(slug, body.items as { variantId: string; quantity: number }[]);
  return Response.json(res.body, { status: res.status });
}
