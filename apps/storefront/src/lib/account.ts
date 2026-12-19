import { cookies } from 'next/headers';

/**
 * Conta do cliente na loja. A sessão fica num cookie httpOnly da própria loja
 * (o JavaScript da página não lê), e o servidor da loja repassa o código à API
 * a cada chamada. Cada loja tem o seu cookie, no endereço dela.
 */
export const SESSION_COOKIE = 'opta_conta';

const API_URL = process.env.API_URL ?? 'http://localhost:3333/v1';
const s = (slug: string) => encodeURIComponent(slug);

export type SocialProvider = 'google' | 'facebook';

export type AccountInfo = {
  providers: SocialProvider[];
  socialStartUrl: string;
  termsVersion: string;
  store: { name: string; legalName: string; document: string; email: string; whatsapp: string; city: string };
};

export type Address = { recipient?: string; zip: string; street: string; number: string; complement?: string; district: string; city: string; state: string };

export type Profile = {
  id: string;
  name: string;
  email: string;
  phone: string;
  document: string;
  address: Address | null;
  marketingOptIn: boolean;
  providers: ('email' | SocialProvider)[];
  createdAt: string | null;
};

export type AccountOrder = {
  id: string;
  number: number;
  status: 'pending' | 'paid' | 'preparing' | 'shipped' | 'delivered' | 'canceled';
  placedAt: string;
  totalCents: number;
  itemsCount: number;
  token: string | null;
};

/** Assinatura mensal da cliente (Minha conta). */
export type AccountSubscription = {
  id: string;
  status: 'active' | 'past_due' | 'canceled';
  product: { name: string; variantLabel: string; image: string | null };
  priceCents: number;
  shippingCents: number;
  totalCents: number;
  card: { brand: string; last4: string };
  shipping: { carrier: string; service: string; address: Address };
  cyclesPaid: number;
  nextChargeDate: string | null;
  startedAt: string | null;
  canceledAt: string | null;
};

/** Sessão aberta pela API (login, cadastro ou volta do Google/Facebook). */
export type OpenedSession = { token: string; expiresAt: string; customer: Profile };

/**
 * Chamada à API da conta. `ip` é o do cliente (o limite de tentativas de login
 * conta por pessoa, não pelo servidor da loja, que é um só para todos).
 */
export async function accountApi(
  slug: string,
  path: string,
  init: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; session?: string; ip?: string } = {},
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.session) headers['x-customer-session'] = init.session;
  if (init.ip) headers['x-forwarded-for'] = init.ip;
  try {
    const res = await fetch(`${API_URL}/public/storefront/${s(slug)}/account/${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
    });
    return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) };
  } catch {
    return { status: 503, body: { message: 'A loja não respondeu agora. Tente de novo em instantes.' } };
  }
}

export async function loadAccountInfo(slug: string): Promise<AccountInfo | null> {
  const res = await accountApi(slug, 'info');
  return res.status === 200 ? (res.body as AccountInfo) : null;
}

/** Código da sessão guardado no cookie da loja. */
export async function sessionToken(): Promise<string | undefined> {
  const v = (await cookies()).get(SESSION_COOKIE)?.value;
  return v && /^[\w-]{20,100}$/.test(v) ? v : undefined;
}

/** Cliente logado nesta loja, ou null. */
export async function currentCustomer(slug: string): Promise<Profile | null> {
  const session = await sessionToken();
  if (!session) return null;
  const res = await accountApi(slug, 'me', { session });
  return res.status === 200 ? (res.body as Profile) : null;
}

export async function loadAccountOrders(slug: string): Promise<AccountOrder[]> {
  const session = await sessionToken();
  if (!session) return [];
  const res = await accountApi(slug, 'orders', { session });
  return res.status === 200 ? (res.body as { items: AccountOrder[] }).items : [];
}

export async function loadAccountSubscriptions(slug: string): Promise<AccountSubscription[]> {
  const session = await sessionToken();
  if (!session) return [];
  const res = await accountApi(slug, 'subscriptions', { session });
  return res.status === 200 ? (res.body as { items: AccountSubscription[] }).items : [];
}

/** Guarda a sessão no cookie da loja (só em rotas e ações do servidor). */
export async function saveSession(opened: OpenedSession) {
  (await cookies()).set(SESSION_COOKIE, opened.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: new Date(opened.expiresAt),
  });
}

export async function clearSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

/** IP do cliente como o Caddy informou (primeiro da lista). */
export const clientIp = (request: Request) => request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || undefined;

/** Caminho da loja para voltar depois do login: só "/algo" dentro da loja. */
export const safeNext = (v: string | null | undefined) => (v && /^\/(?![/\\])[^\s]*$/.test(v) && v.length <= 300 ? v : '/');

/** Mantém o `?loja=` do desenvolvimento (em produção a loja vem do endereço). */
export function withLoja(path: string, loja: string | null | undefined) {
  if (!loja || process.env.NODE_ENV === 'production') return path;
  return `${path}${path.includes('?') ? '&' : '?'}loja=${encodeURIComponent(loja)}`;
}

/**
 * Redirecionamento dentro da loja com endereço relativo: atrás do Caddy, a URL
 * que o servidor da loja enxerga não é a pública.
 */
export const seeOther = (path: string) => new Response(null, { status: 303, headers: { location: path } });

// ---------- Mensagens com a loja ----------

export type ChatTopic = 'duvida' | 'sugestao' | 'ajuda' | 'pedido';

export type StoreConversation = {
  id: string;
  topic: ChatTopic;
  topicLabel: string;
  subject: string;
  status: 'open' | 'closed';
  orderNumber: number | null;
  lastMessageAt: string;
  lastMessageFrom: 'customer' | 'store' | 'opta';
  lastMessagePreview: string;
  messagesCount: number;
  unread: number;
  createdAt: string;
};

export type StoreMessage = { id: string; from: 'customer' | 'store' | 'opta'; authorName: string; text: string; createdAt: string; mine: boolean };
export type StoreThread = { conversation: StoreConversation; messages: StoreMessage[] };

/** Identificador de conversa (ObjectId): o resto nem chega à API. */
export const isConversationId = (id: string) => /^[a-f\d]{24}$/i.test(id);

export async function loadConversations(slug: string): Promise<StoreConversation[]> {
  const session = await sessionToken();
  if (!session) return [];
  const res = await accountApi(slug, 'conversations', { session });
  return res.status === 200 ? (res.body as { items: StoreConversation[] }).items : [];
}

export async function loadConversation(slug: string, id: string): Promise<StoreThread | null> {
  const session = await sessionToken();
  if (!session || !isConversationId(id)) return null;
  const res = await accountApi(slug, `conversations/${id}`, { session });
  return res.status === 200 ? (res.body as StoreThread) : null;
}
