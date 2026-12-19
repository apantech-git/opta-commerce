/**
 * Medição da loja: Google Analytics 4 e Pixel da Meta, configurados pelo
 * lojista no painel. Nada carrega antes de o cliente aceitar os cookies (LGPD).
 * Só roda no navegador.
 */

export type Tracking = { ga4Id: string | null; metaPixelId: string | null; serverPurchase: boolean };
export type Consent = 'granted' | 'denied';

export type TrackItem = { id: string; name: string; variant?: string; priceCents: number; quantity: number };
type EventData = { items: TrackItem[]; valueCents: number; transactionId?: string; shippingCents?: number };
export type TrackEvent = 'view_item' | 'add_to_cart' | 'begin_checkout' | 'purchase';

type Gtag = (...args: unknown[]) => void;
type Fbq = ((...args: unknown[]) => void) & { queue?: unknown[]; loaded?: boolean; version?: string; callMethod?: (...a: unknown[]) => void; push?: unknown };
declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Gtag;
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

let config: (Tracking & { slug: string }) | null = null;
let loaded = false;
/** Eventos da página antes de carregar (a moldura configura depois dos componentes, e o cliente pode aceitar depois). */
let pending: { event: TrackEvent; data: EventData; orderId?: string }[] = [];
const listeners = new Set<() => void>();

const key = (slug: string) => `opta-cookies:${slug}`;

export function readConsent(slug: string): Consent | null {
  try {
    const v = localStorage.getItem(key(slug));
    return v === 'granted' || v === 'denied' ? v : null;
  } catch {
    return null;
  }
}

/** Guarda a escolha do cliente. Aceitar carrega as medições na hora; recusar depois de aceitar recarrega a página sem elas. */
export function setConsent(slug: string, value: Consent | null) {
  try {
    if (value) localStorage.setItem(key(slug), value);
    else localStorage.removeItem(key(slug));
  } catch {
    // Navegação privada sem armazenamento: vale só nesta página.
  }
  if (value === 'granted') start();
  else {
    pending = [];
    if (loaded) window.location.reload();
  }
  for (const fn of listeners) fn();
}

export function onConsentChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Chamado pela moldura da loja: guarda a configuração e, se já houver consentimento, carrega. */
export function configureTracking(slug: string, tracking: Tracking | null) {
  config = tracking ? { ...tracking, slug } : null;
  const consent = config ? readConsent(slug) : 'denied';
  if (consent === 'granted') start();
  else if (consent === 'denied') pending = [];
}

function script(src: string) {
  const s = document.createElement('script');
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

function start() {
  if (loaded || !config) return;
  loaded = true;
  if (config.ga4Id) {
    window.dataLayer = window.dataLayer ?? [];
    window.gtag = function gtag() {
      // O gtag espera o objeto `arguments`, não um array.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    window.gtag('js', new Date());
    window.gtag('config', config.ga4Id);
    script(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(config.ga4Id)}`);
  }
  if (config.metaPixelId) {
    if (!window.fbq) {
      const fbq: Fbq = function (...args: unknown[]) {
        if (fbq.callMethod) fbq.callMethod(...args);
        else fbq.queue!.push(args);
      };
      fbq.push = fbq;
      fbq.loaded = true;
      fbq.version = '2.0';
      fbq.queue = [];
      window.fbq = window._fbq = fbq;
      script('https://connect.facebook.net/en_US/fbevents.js');
    }
    window.fbq('init', config.metaPixelId);
    window.fbq('track', 'PageView');
  }
  const queued = pending;
  pending = [];
  for (const q of queued) send(q.event, q.data, q.orderId);
}

/** Página nova numa navegação dentro da loja (o Google já conta sozinho pelas mudanças de endereço). */
export function pageView() {
  if (loaded && config?.metaPixelId) window.fbq?.('track', 'PageView');
}

const PIXEL: Record<TrackEvent, string> = {
  view_item: 'ViewContent',
  add_to_cart: 'AddToCart',
  begin_checkout: 'InitiateCheckout',
  purchase: 'Purchase',
};

/** Evento de compra para o Google e a Meta, se o cliente aceitou. */
let lastView = { key: '', at: 0 };

export function track(event: TrackEvent, data: EventData) {
  // A mesma página vista duas vezes seguidas (efeito repetido do React) conta uma vez.
  if (event === 'view_item') {
    const key = data.items.map((i) => i.id).join(',');
    if (key === lastView.key && Date.now() - lastView.at < 2000) return;
    lastView = { key, at: Date.now() };
  }
  send(event, data);
}

function send(event: TrackEvent, data: EventData, orderId?: string) {
  if (!loaded) {
    if (pending.length < 20) pending.push({ event, data, orderId });
    return;
  }
  if (!config) return;
  if (orderId) {
    // Compra: uma vez por pedido neste navegador.
    const k = `opta-compra:${orderId}`;
    try {
      if (localStorage.getItem(k)) return;
      localStorage.setItem(k, '1');
    } catch {
      return;
    }
  }
  const value = data.valueCents / 100;
  if (config.ga4Id && window.gtag && !(event === 'purchase' && config.serverPurchase)) {
    window.gtag('event', event, {
      currency: 'BRL',
      value,
      ...(data.transactionId && { transaction_id: data.transactionId }),
      ...(data.shippingCents != null && { shipping: data.shippingCents / 100 }),
      items: data.items.map((i) => ({
        item_id: i.id,
        item_name: i.name,
        ...(i.variant && { item_variant: i.variant }),
        price: i.priceCents / 100,
        quantity: i.quantity,
      })),
    });
  }
  if (config.metaPixelId && window.fbq) {
    window.fbq(
      'track',
      PIXEL[event],
      {
        currency: 'BRL',
        value,
        content_type: 'product',
        content_ids: data.items.map((i) => i.id),
        contents: data.items.map((i) => ({ id: i.id, quantity: i.quantity })),
        num_items: data.items.reduce((s, i) => s + i.quantity, 0),
      },
      // A Meta descarta compras repetidas com o mesmo identificador.
      data.transactionId ? { eventID: `pedido-${data.transactionId}` } : undefined,
    );
  }
}

/** Compra feita: uma vez por pedido neste navegador. */
export function trackPurchaseOnce(orderId: string, data: EventData) {
  send('purchase', data, orderId);
}

function cookie(name: string) {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

/** Identificadores do visitante no Google (cookies _ga), para a compra confirmada depois pela API. */
export function analyticsIds(): { gaClientId: string; gaSessionId?: string } | undefined {
  if (!loaded || !config?.ga4Id) return undefined;
  const ga = cookie('_ga')?.match(/^GA\d\.\d\.(\d+\.\d+)$/);
  if (!ga) return undefined;
  const s = cookie(`_ga_${config.ga4Id.replace(/^G-/, '')}`);
  // GS1.1.<sessão>.… ou GS2.1.s<sessão>$o1$…
  const session = s?.match(/^GS1\.\d\.(\d+)\./)?.[1] ?? s?.match(/^GS2\.\d\.s(\d+)/)?.[1];
  return { gaClientId: ga[1]!, ...(session && { gaSessionId: session }) };
}

