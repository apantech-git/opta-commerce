import { type ResolvedAppearance, STORE_DOMAIN } from '@opta/shared';
import { permanentRedirect } from 'next/navigation';
import type { Tracking } from './tracking';

/** Cartão de produto, como a API manda nas listas (início, catálogo, parecidos). */
export type StoreProduct = {
  id: string;
  slug: string;
  name: string;
  image: string | null;
  hoverImage: string | null;
  priceCents: number;
  compareAtPriceCents: number | null;
  options: { name: string; count: number }[];
  inStock: boolean;
  featured: boolean;
  /** Assinatura mensal: o preço é por mês e o cartão leva à página do produto. */
  subscription: boolean;
  categoryIds: string[];
  /** Só quando o produto tem uma única variação com estoque: dá para pôr na sacola direto do cartão. */
  variantId: string | null;
};

export type StoreCategory = { id: string; name: string; slug: string; count: number; image: string | null };

/** O que toda página da loja recebe: a loja, a aparência e as categorias com produtos. */
export type StoreShell = {
  store: { name: string; slug: string; whatsapp: string | null; email: string | null };
  /** Google Analytics e Pixel da Meta configurados pelo lojista (null: nenhum). */
  tracking: Tracking | null;
  appearance: ResolvedAppearance;
  categories: StoreCategory[];
};

export type StorefrontData = StoreShell & { products: StoreProduct[] };

export const SORTS = ['featured', 'price-asc', 'price-desc', 'newest'] as const;
export type Sort = (typeof SORTS)[number];

export type CatalogData = StoreShell & {
  category: { id: string; name: string; slug: string } | null;
  query: string;
  sort: Sort;
  page: number;
  pages: number;
  total: number;
  products: StoreProduct[];
};

export type ProductVariant = {
  id: string;
  options: Record<string, string>;
  priceCents: number;
  compareAtPriceCents: number | null;
  stock: number;
};

export type ProductDetail = {
  id: string;
  slug: string;
  name: string;
  description: string;
  /** Vendido por assinatura mensal (não vai para a sacola). */
  subscription: boolean;
  images: { url: string; alt: string }[];
  options: { name: string; values: string[] }[];
  variants: ProductVariant[];
  categories: { id: string; name: string; slug: string }[];
  seo: { title: string; description: string };
};

export type ProductData = StoreShell & { product: ProductDetail; related: StoreProduct[] };

export type CartLine =
  | { variantId: string; status: 'removed'; requested: number }
  | {
      variantId: string;
      status: 'ok' | 'reduced' | 'unavailable';
      requested: number;
      quantity: number;
      stock: number;
      productId: string;
      productSlug: string;
      name: string;
      variantLabel: string;
      image: string | null;
      unitPriceCents: number;
      compareAtPriceCents: number | null;
      totalCents: number;
    };

export type PricedCart = { lines: CartLine[]; subtotalCents: number; count: number };

const API_URL = process.env.API_URL ?? 'http://localhost:3333/v1';
/** Lojas da plataforma: `<slug>.serv.optacommerce.com.br`. */
const HOST_SUFFIX = process.env.STORE_HOST_SUFFIX ?? `.${STORE_DOMAIN}`;

/**
 * Qual loja mostrar: pelo subdomínio em produção. Em desenvolvimento
 * (localhost) vale `?loja=<slug>`, e sem ele a loja de `DEV_STORE_SLUG`.
 */
export function storeSlug(host: string | null, query: string | string[] | undefined): string | null {
  const h = (host ?? '').split(':')[0]!.toLowerCase();
  if (h.endsWith(HOST_SUFFIX)) {
    const slug = h.slice(0, -HOST_SUFFIX.length);
    return /^[a-z0-9-]+$/.test(slug) ? slug : null;
  }
  if (process.env.NODE_ENV !== 'production' || h === 'localhost') {
    const q = Array.isArray(query) ? query[0] : query;
    return q && /^[a-z0-9-]+$/.test(q) ? q : (process.env.DEV_STORE_SLUG ?? 'illuminare');
  }
  return null;
}

/**
 * Endereço antigo de uma loja que trocou de nome: leva o cliente para a mesma
 * página no endereço novo (redirecionamento permanente, bom para o Google).
 */
export async function redirectIfMoved(slug: string, path: string, host: string | null) {
  const res = await fetch(`${API_URL}/public/storefront/${encodeURIComponent(slug)}/moved`, { cache: 'no-store' });
  if (!res.ok) return;
  const to = ((await res.json()) as { slug?: unknown }).slug;
  if (typeof to !== 'string' || !/^[a-z0-9-]+$/.test(to) || to === slug) return;
  const onPlatform = (host ?? '').split(':')[0]!.toLowerCase().endsWith(HOST_SUFFIX);
  if (onPlatform) permanentRedirect(`https://${to}${HOST_SUFFIX}${path}`);
  // Em desenvolvimento a loja vem de ?loja=.
  const [base, query] = path.split('?');
  const q = new URLSearchParams(query);
  q.set('loja', to);
  permanentRedirect(`${base}?${q}`);
}

/** GET na API pública da loja; null quando a loja (ou o item) não existe. */
async function get<T>(path: string): Promise<T | null> {
  const res = await fetch(`${API_URL}/public/storefront/${path}`, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API respondeu ${res.status} em ${path}.`);
  return (await res.json()) as T;
}

const s = (slug: string) => encodeURIComponent(slug);

export const loadStorefront = (slug: string) => get<StorefrontData>(s(slug));
export const loadShell = (slug: string) => get<StoreShell>(`${s(slug)}/shell`);
export const loadProduct = (slug: string, product: string) => get<ProductData>(`${s(slug)}/products/${encodeURIComponent(product)}`);

export function loadCatalog(slug: string, q: { category?: string; q?: string; sort?: Sort; page?: number }) {
  const params = new URLSearchParams();
  if (q.category) params.set('category', q.category);
  if (q.q) params.set('q', q.q);
  if (q.sort && q.sort !== 'featured') params.set('sort', q.sort);
  if (q.page && q.page > 1) params.set('page', String(q.page));
  const qs = params.toString();
  return get<CatalogData>(`${s(slug)}/products${qs ? `?${qs}` : ''}`);
}

/** Preço da sacola, sempre calculado pela API. Chamado pela rota /api/sacola da própria loja. */
export async function priceCart(slug: string, items: { variantId: string; quantity: number }[]): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${API_URL}/public/storefront/${s(slug)}/cart`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ items }),
    cache: 'no-store',
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

/** Origem do Dashboard, a única que pode mandar a aparência em edição para a prévia. */
export const dashboardOrigin = () => process.env.DASHBOARD_ORIGIN ?? 'http://localhost:5173';

/** Primeiro valor de um parâmetro da URL. */
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// ---------- Finalização da compra ----------

export type ShippingOption = { id: string; carrier: string; service: string; priceCents: number; deadlineDays: number };

export type OrderStatus = 'pending' | 'paid' | 'preparing' | 'shipped' | 'delivered' | 'canceled';

/** Pedido como o cliente vê na página dele (link com código). */
export type PublicOrder = {
  id: string;
  number: number;
  status: OrderStatus;
  placedAt: string;
  store: { name: string; whatsapp: string | null; email: string | null };
  customer: { name: string; email: string };
  items: { id: string; name: string; variantLabel: string; image: string | null; quantity: number; unitPriceCents: number; totalCents: number }[];
  subtotalCents: number;
  shippingCents: number;
  discountCents: number;
  totalCents: number;
  shipping: {
    carrier: string;
    service: string;
    deadlineDays: number | null;
    trackingCode: string | null;
    address: { recipient?: string; zip: string; street: string; number: string; complement?: string; district: string; city: string; state: string };
  };
  payment: {
    method: 'pix' | 'card';
    paidAt: string | null;
    expiresAt: string | null;
    invoiceUrl: string | null;
    pix: { payload: string; image: string } | null;
  };
};

/** A loja está recebendo pedidos online? (conta de pagamento aprovada, endereço de envio e frete configurados) */
export async function checkoutAvailable(slug: string): Promise<boolean> {
  const data = await get<{ available: boolean }>(`${s(slug)}/checkout`);
  return !!data?.available;
}

/**
 * Repassa um pedido do navegador para a API pública da loja, devolvendo o
 * status e a resposta como vieram (as mensagens de erro já são para o cliente).
 */
export async function forwardToApi(slug: string, path: string, init: { method: 'GET' | 'POST'; body?: unknown; session?: string; ip?: string }) {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.session) headers['x-customer-session'] = init.session;
  if (init.ip) headers['x-forwarded-for'] = init.ip;
  try {
    const res = await fetch(`${API_URL}/public/storefront/${s(slug)}/${path}`, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { status: 503, body: { message: 'A loja não respondeu agora. Tente de novo em instantes.' } };
  }
}
