import { clientIp, sessionToken } from '@/lib/account';
import { forwardToApi, storeSlug } from '@/lib/storefront';

/**
 * Fecha a compra. Só repassa o que o cliente preencheu e a sessão da conta
 * dele: preços, frete e total são calculados pela API, nunca aqui nem no navegador.
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const slug = storeSlug(request.headers.get('host'), url.searchParams.get('loja') ?? undefined);
  if (!slug) return Response.json({ message: 'Loja não encontrada.' }, { status: 404 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return Response.json({ message: 'Pedido inválido.' }, { status: 422 });
  const res = await forwardToApi(slug, 'checkout', { method: 'POST', body, session: await sessionToken(), ip: clientIp(request) });
  return Response.json(res.body, { status: res.status });
}
