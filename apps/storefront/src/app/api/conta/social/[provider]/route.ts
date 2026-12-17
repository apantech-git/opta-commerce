import { loadAccountInfo, safeNext, seeOther, withLoja } from '@/lib/account';
import { storeSlug } from '@/lib/storefront';

/**
 * Entrar com Google ou Facebook: manda para a API, que fala com o provedor e
 * devolve o cliente para esta loja (o endereço de volta é conferido lá).
 */
export async function GET(request: Request, ctx: RouteContext<'/api/conta/social/[provider]'>) {
  const { provider } = await ctx.params;
  const url = new URL(request.url);
  const loja = url.searchParams.get('loja');
  const slug = storeSlug(request.headers.get('host'), loja ?? undefined);
  const next = safeNext(url.searchParams.get('volta'));
  const info = slug ? await loadAccountInfo(slug) : null;
  if (!slug || !info || (provider !== 'google' && provider !== 'facebook') || !info.providers.includes(provider)) {
    return seeOther(withLoja(`/entrar?erro=indisponivel&volta=${encodeURIComponent(next)}`, loja));
  }
  // Endereço público da loja (atrás do Caddy, o protocolo vem no X-Forwarded-Proto).
  const proto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '');
  const origin = `${proto}://${request.headers.get('host') ?? url.host}`;
  const q = new URLSearchParams({ store: slug, origin, next });
  return Response.redirect(`${info.socialStartUrl}/${provider}/start?${q}`, 303);
}
