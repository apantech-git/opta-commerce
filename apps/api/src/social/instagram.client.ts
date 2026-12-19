import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { demoAvatar, demoPostImage } from './demo-images.js';
import type { Env } from '../config/env.js';

/**
 * Instagram das lojas pela "Instagram API com login do Instagram"
 * (graph.instagram.com): só contas profissionais (Empresa ou Criador).
 */

export const INSTAGRAM_SCOPES = ['instagram_business_basic', 'instagram_business_manage_insights', 'instagram_business_manage_comments'] as const;

export type IgToken = { token: string; expiresAt: Date };

export type IgProfile = {
  id: string;
  username: string;
  name: string;
  pictureUrl: string | null;
  followersCount: number;
  followsCount: number;
  mediaCount: number;
  accountType: string;
};

/** Totais da conta num período (null: a Meta não mandou, ex.: conta com menos de 100 seguidores). */
export type IgAccountTotals = {
  reach: number | null;
  views: number | null;
  accountsEngaged: number | null;
  totalInteractions: number | null;
  likes: number | null;
  comments: number | null;
  saves: number | null;
  shares: number | null;
  profileViews: number | null;
  linkTaps: number | null;
  follows: number | null;
  unfollows: number | null;
};

export type IgDayValue = { date: string; value: number };

export type IgMediaKind = 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM';

export type IgMedia = {
  id: string;
  kind: IgMediaKind;
  /** FEED, REELS ou STORY (pode faltar: a Meta nem sempre manda). */
  product: string | null;
  caption: string;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  permalink: string;
  timestamp: string;
  likeCount: number | null;
  commentsCount: number;
};

export type IgMediaInsights = {
  reach: number | null;
  views: number | null;
  saves: number | null;
  shares: number | null;
  totalInteractions: number | null;
};

export type IgComment = {
  id: string;
  text: string;
  username: string;
  timestamp: string;
  likeCount: number;
  hidden: boolean;
  replies: Omit<IgComment, 'replies'>[];
};

/** Erro da Meta com mensagem para o lojista. `expired`: o token não vale mais (reconectar). */
export class InstagramError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly expired = false,
  ) {
    super(message);
  }
}

export abstract class InstagramClient {
  /** Há app da Meta configurado (ou a conta de demonstração, em desenvolvimento). */
  abstract enabled(): boolean;
  /** Conta de demonstração (sem app da Meta, só em desenvolvimento). */
  abstract demo(): boolean;
  abstract authorizeUrl(state: string, redirectUri: string): string;
  /** Código da volta vira token de 60 dias. */
  abstract exchange(code: string, redirectUri: string): Promise<IgToken & { permissions: string[] }>;
  abstract refresh(token: string): Promise<IgToken>;
  abstract profile(token: string): Promise<IgProfile>;
  abstract accountTotals(token: string, userId: string, since: Date, until: Date): Promise<IgAccountTotals>;
  /** Alcance por dia. */
  abstract reachByDay(token: string, userId: string, since: Date, until: Date): Promise<IgDayValue[]>;
  abstract media(token: string, userId: string, after?: string): Promise<{ items: IgMedia[]; next: string | null }>;
  abstract mediaInsights(token: string, media: Pick<IgMedia, 'id' | 'kind' | 'product'>): Promise<IgMediaInsights | null>;
  abstract comments(token: string, mediaId: string): Promise<IgComment[]>;
  abstract reply(token: string, commentId: string, message: string): Promise<{ id: string }>;
  abstract hide(token: string, commentId: string, hide: boolean): Promise<void>;
  abstract deleteComment(token: string, commentId: string): Promise<void>;
}

const GRAPH = 'https://graph.instagram.com/v24.0';
const TIMEOUT_MS = 15_000;

/** "2026-12-18" (dia no horário de Brasília) de um instante da Meta. */
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const unix = (d: Date) => Math.floor(d.getTime() / 1000);

type Insight = { name: string; total_value?: { value: number; breakdowns?: { results: { dimension_values: string[]; value: number }[] }[] }; values?: { value: number; end_time: string }[] };

@Injectable()
export class GraphInstagramClient extends InstagramClient {
  private readonly log = new Logger('Instagram');

  constructor(private readonly config: ConfigService<Env, true>) {
    super();
  }

  private keys() {
    return { id: this.config.get('INSTAGRAM_APP_ID', { infer: true }), secret: this.config.get('INSTAGRAM_APP_SECRET', { infer: true }) };
  }

  enabled() {
    const k = this.keys();
    return !!k.id && !!k.secret;
  }

  demo() {
    return false;
  }

  authorizeUrl(state: string, redirectUri: string) {
    const q = new URLSearchParams({
      client_id: this.keys().id,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: INSTAGRAM_SCOPES.join(','),
      state,
      enable_fb_login: '0',
    });
    return `https://www.instagram.com/oauth/authorize?${q}`;
  }

  async exchange(code: string, redirectUri: string) {
    const { id, secret } = this.keys();
    const form = new URLSearchParams({
      client_id: id,
      client_secret: secret,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code: code.replace(/#_$/, ''),
    });
    const short = await this.request<{ data?: { access_token: string; permissions?: string }[]; access_token?: string; permissions?: string | string[] }>(
      'https://api.instagram.com/oauth/access_token',
      { method: 'POST', body: form },
    );
    const first = short.data?.[0] ?? { access_token: short.access_token ?? '', permissions: short.permissions };
    if (!first.access_token) throw new InstagramError('O Instagram não devolveu o acesso. Tente conectar de novo.', 502);
    const perms = Array.isArray(first.permissions) ? first.permissions : (first.permissions ?? '').split(',').filter(Boolean);
    const long = await this.request<{ access_token: string; expires_in: number }>(
      `https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: secret, access_token: first.access_token })}`,
    );
    return { token: long.access_token, expiresAt: new Date(Date.now() + long.expires_in * 1000), permissions: perms };
  }

  async refresh(token: string) {
    const res = await this.request<{ access_token: string; expires_in: number }>(
      `https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token })}`,
    );
    return { token: res.access_token, expiresAt: new Date(Date.now() + res.expires_in * 1000) };
  }

  async profile(token: string): Promise<IgProfile> {
    const p = await this.get<{
      user_id?: string;
      id: string;
      username: string;
      name?: string;
      profile_picture_url?: string;
      followers_count?: number;
      follows_count?: number;
      media_count?: number;
      account_type?: string;
    }>(token, '/me', { fields: 'user_id,username,name,profile_picture_url,followers_count,follows_count,media_count,account_type' });
    return {
      id: p.user_id ?? p.id,
      username: p.username,
      name: p.name ?? '',
      pictureUrl: p.profile_picture_url ?? null,
      followersCount: p.followers_count ?? 0,
      followsCount: p.follows_count ?? 0,
      mediaCount: p.media_count ?? 0,
      accountType: p.account_type ?? '',
    };
  }

  async accountTotals(token: string, userId: string, since: Date, until: Date): Promise<IgAccountTotals> {
    const base = { period: 'day', metric_type: 'total_value', since: String(unix(since)), until: String(unix(until)) };
    // Métricas "em desenvolvimento" podem falhar sozinhas: cada grupo é pedido à parte.
    const groups = [
      'reach,accounts_engaged,total_interactions,likes,comments,saves,shares',
      'profile_views,profile_links_taps',
      'views',
    ];
    const found = new Map<string, number>();
    for (const metric of groups) {
      try {
        const res = await this.get<{ data: Insight[] }>(token, `/${userId}/insights`, { ...base, metric });
        for (const m of res.data) if (m.total_value) found.set(m.name, m.total_value.value);
      } catch (err) {
        if (err instanceof InstagramError && err.expired) throw err;
        this.log.warn(`Métricas ${metric} indisponíveis: ${(err as Error).message}`);
      }
    }
    let follows: number | null = null;
    let unfollows: number | null = null;
    try {
      const res = await this.get<{ data: Insight[] }>(token, `/${userId}/insights`, { ...base, metric: 'follows_and_unfollows', breakdown: 'follow_type' });
      const results = res.data[0]?.total_value?.breakdowns?.[0]?.results ?? [];
      follows = results.find((r) => r.dimension_values[0] === 'FOLLOWER')?.value ?? null;
      unfollows = results.find((r) => r.dimension_values[0] === 'NON_FOLLOWER')?.value ?? null;
    } catch (err) {
      if (err instanceof InstagramError && err.expired) throw err;
      // Menos de 100 seguidores: a Meta não manda.
    }
    const n = (k: string) => found.get(k) ?? null;
    return {
      reach: n('reach'),
      views: n('views'),
      accountsEngaged: n('accounts_engaged'),
      totalInteractions: n('total_interactions'),
      likes: n('likes'),
      comments: n('comments'),
      saves: n('saves'),
      shares: n('shares'),
      profileViews: n('profile_views'),
      linkTaps: n('profile_links_taps'),
      follows,
      unfollows,
    };
  }

  async reachByDay(token: string, userId: string, since: Date, until: Date) {
    const res = await this.get<{ data: Insight[] }>(token, `/${userId}/insights`, {
      metric: 'reach',
      period: 'day',
      metric_type: 'time_series',
      since: String(unix(since)),
      until: String(unix(until)),
    });
    // O fim de cada dia vem às 07:00 UTC do dia seguinte: o valor é do dia anterior.
    return (res.data[0]?.values ?? []).map((v) => ({ date: dayOf(new Date(new Date(v.end_time).getTime() - 12 * 3600_000).toISOString()), value: v.value }));
  }

  async media(token: string, userId: string, after?: string) {
    const fields = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count';
    type Raw = {
      id: string;
      caption?: string;
      media_type: IgMediaKind;
      media_product_type?: string;
      media_url?: string;
      thumbnail_url?: string;
      permalink: string;
      timestamp: string;
      like_count?: number;
      comments_count?: number;
    };
    const params = { fields, limit: '24', ...(after && { after }) };
    let res: { data: Raw[]; paging?: { cursors?: { after?: string }; next?: string } };
    try {
      res = await this.get(token, `/${userId}/media`, params);
    } catch (err) {
      // Alguns campos são só do login pelo Facebook: tenta de novo sem eles.
      if (!(err instanceof InstagramError) || err.expired || err.status !== 400) throw err;
      res = await this.get(token, `/${userId}/media`, { ...params, fields: fields.replace('caption,', '').replace('media_product_type,', '') });
    }
    return {
      items: res.data.map((m) => ({
        id: m.id,
        kind: m.media_type,
        product: m.media_product_type ?? null,
        caption: m.caption ?? '',
        mediaUrl: m.media_url ?? null,
        thumbnailUrl: m.thumbnail_url ?? null,
        permalink: m.permalink,
        timestamp: m.timestamp,
        likeCount: m.like_count ?? null,
        commentsCount: m.comments_count ?? 0,
      })),
      next: res.paging?.next ? (res.paging.cursors?.after ?? null) : null,
    };
  }

  async mediaInsights(token: string, media: Pick<IgMedia, 'id' | 'kind' | 'product'>) {
    const metric = 'reach,views,saved,shares,total_interactions';
    try {
      const res = await this.get<{ data: Insight[] }>(token, `/${media.id}/insights`, { metric });
      const v = (k: string) => {
        const m = res.data.find((d) => d.name === k);
        return m?.values?.[0]?.value ?? m?.total_value?.value ?? null;
      };
      return { reach: v('reach'), views: v('views'), saves: v('saved'), shares: v('shares'), totalInteractions: v('total_interactions') };
    } catch (err) {
      if (err instanceof InstagramError && err.expired) throw err;
      return null;
    }
  }

  async comments(token: string, mediaId: string) {
    type Raw = { id: string; text?: string; username?: string; timestamp: string; like_count?: number; hidden?: boolean };
    const res = await this.get<{ data: (Raw & { replies?: { data: Raw[] } })[] }>(token, `/${mediaId}/comments`, {
      fields: 'id,text,username,timestamp,like_count,hidden,replies{id,text,username,timestamp,like_count,hidden}',
      limit: '50',
    });
    const map = (c: Raw) => ({ id: c.id, text: c.text ?? '', username: c.username ?? '', timestamp: c.timestamp, likeCount: c.like_count ?? 0, hidden: !!c.hidden });
    return res.data.map((c) => ({ ...map(c), replies: (c.replies?.data ?? []).map(map) }));
  }

  async reply(token: string, commentId: string, message: string) {
    return this.request<{ id: string }>(`${GRAPH}/${encodeURIComponent(commentId)}/replies`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ message }),
    });
  }

  async hide(token: string, commentId: string, hide: boolean) {
    await this.request(`${GRAPH}/${encodeURIComponent(commentId)}?hide=${hide}`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
  }

  async deleteComment(token: string, commentId: string) {
    await this.request(`${GRAPH}/${encodeURIComponent(commentId)}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
  }

  private get<T>(token: string, path: string, params: Record<string, string>) {
    return this.request<T>(`${GRAPH}${path}?${new URLSearchParams(params)}`, { headers: { authorization: `Bearer ${token}` } });
  }

  /** Chamada à Meta. O token vai no cabeçalho e nunca aparece no log. */
  private async request<T = Record<string, unknown>>(url: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new InstagramError('O Instagram não respondeu agora. Tente de novo em instantes.', 503);
    }
    const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string; code?: number; error_subcode?: number; type?: string } }) | null;
    if (res.ok && body && !body.error) return body;
    const e = body?.error;
    const expired = e?.code === 190 || (e?.code === 24 && e.error_subcode === 2207006) || res.status === 401;
    const path = url.replace(/\?.*$/, '').replace(/^https:\/\/[^/]+/, '');
    this.log.warn(`${init.method ?? 'GET'} ${path}: ${res.status} (${e?.code ?? '-'}/${e?.error_subcode ?? '-'}) ${e?.message ?? ''}`);
    if (expired) throw new InstagramError('O acesso ao Instagram venceu ou foi removido. Conecte a conta de novo.', 401, true);
    if (e?.code === 4 || e?.code === 17 || e?.code === 32 || res.status === 429) {
      throw new InstagramError('O Instagram pediu uma pausa nas consultas. Tente de novo em alguns minutos.', 429);
    }
    throw new InstagramError(e?.message ? `Instagram: ${e.message}` : 'O Instagram recusou o pedido.', res.status >= 500 ? 502 : 400);
  }
}

// ---------- Demonstração (desenvolvimento, sem app da Meta) ----------

/** Números estáveis por semente: a demonstração mostra os mesmos dados a cada carga. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32;
    return s / 2 ** 32;
  };
}

const DEMO_CAPTIONS = [
  'Coleção nova chegando! Qual armação combina mais com você?',
  'Bastidores da sessão de fotos de verão.',
  'Dica: como limpar as lentes sem riscar.',
  'Promoção de fim de ano: 15% off com o cupom VERAO15.',
  'Nosso best-seller voltou ao estoque.',
  'Reel: 3 formatos de rosto e o óculos ideal para cada um.',
  'Clientes felizes são o nosso melhor anúncio.',
  'Estojo novo, mais resistente e com flanela.',
  'Sorteio! Marque dois amigos e concorra.',
  'Como escolher a lente certa para dirigir.',
  'Novidade: armações em acetato reciclado.',
  'Bom dia com sol e proteção UV400.',
];

/** Conta de demonstração: o fluxo inteiro funciona sem a Meta (só em desenvolvimento). */
@Injectable()
export class DemoInstagramClient extends InstagramClient {
  private readonly hidden = new Set<string>();
  private readonly deleted = new Set<string>();
  private readonly extra = new Map<string, IgComment['replies']>();

  enabled() {
    return true;
  }

  demo() {
    return true;
  }

  authorizeUrl(state: string, redirectUri: string) {
    return `${redirectUri}?${new URLSearchParams({ code: 'demo', state })}`;
  }

  async exchange() {
    return { token: 'demo-token', expiresAt: new Date(Date.now() + 60 * 86_400_000), permissions: [...INSTAGRAM_SCOPES] };
  }

  async refresh() {
    return { token: 'demo-token', expiresAt: new Date(Date.now() + 60 * 86_400_000) };
  }

  async profile() {
    return {
      id: '17841400000000001',
      username: 'loja.demonstracao',
      name: 'Loja de demonstração',
      pictureUrl: demoAvatar(),
      followersCount: 4826,
      followsCount: 312,
      mediaCount: DEMO_CAPTIONS.length,
      accountType: 'BUSINESS',
    };
  }

  async accountTotals(_t: string, _u: string, since: Date, until: Date) {
    const days = Math.max(1, Math.round((until.getTime() - since.getTime()) / 86_400_000));
    const r = seeded(days * 1000 + Math.floor(since.getTime() / 86_400_000) % 997);
    const per = (base: number) => Math.round(base * days * (0.85 + r() * 0.3));
    const interactions = per(96);
    return {
      reach: per(640),
      views: per(1850),
      accountsEngaged: per(71),
      totalInteractions: interactions,
      likes: Math.round(interactions * 0.78),
      comments: Math.round(interactions * 0.08),
      saves: Math.round(interactions * 0.09),
      shares: Math.round(interactions * 0.05),
      profileViews: per(54),
      linkTaps: per(9),
      follows: per(11),
      unfollows: per(3),
    };
  }

  async reachByDay(_t: string, _u: string, since: Date, until: Date) {
    const out: IgDayValue[] = [];
    const r = seeded(7);
    for (let t = since.getTime(); t < until.getTime(); t += 86_400_000) {
      const d = new Date(t + 12 * 3600_000);
      const weekend = [0, 6].includes(d.getUTCDay());
      out.push({ date: dayOf(d.toISOString()), value: Math.round((weekend ? 820 : 560) * (0.7 + r() * 0.6)) });
    }
    return out;
  }

  async media() {
    const r = seeded(42);
    const now = Date.now();
    return {
      items: DEMO_CAPTIONS.map((caption, i) => {
        const reel = i % 4 === 1 || caption.startsWith('Reel');
        return {
          id: `demo-media-${i + 1}`,
          kind: (reel ? 'VIDEO' : i % 3 === 2 ? 'CAROUSEL_ALBUM' : 'IMAGE') as IgMediaKind,
          product: reel ? 'REELS' : 'FEED',
          caption,
          mediaUrl: demoPostImage(i),
          thumbnailUrl: demoPostImage(i),
          permalink: 'https://www.instagram.com/',
          timestamp: new Date(now - (i * 2 + 1) * 86_400_000 - Math.round(r() * 8) * 3600_000).toISOString(),
          likeCount: Math.round(80 + r() * 420),
          commentsCount: i === 0 ? 3 : Math.round(r() * 24),
        };
      }),
      next: null,
    };
  }

  async mediaInsights(_t: string, media: Pick<IgMedia, 'id'>) {
    const n = Number(media.id.replace(/\D/g, '')) || 1;
    const r = seeded(n * 31);
    const reach = Math.round(900 + r() * 3800);
    return {
      reach,
      views: Math.round(reach * (1.4 + r())),
      saves: Math.round(reach * 0.03 * (0.5 + r())),
      shares: Math.round(reach * 0.015 * (0.5 + r())),
      totalInteractions: Math.round(reach * 0.12 * (0.6 + r())),
    };
  }

  async comments(_t: string, mediaId: string) {
    const base: IgComment[] =
      mediaId === 'demo-media-1'
        ? [
            { id: 'demo-c1', text: 'Amei a armação dourada! Tem em outras cores?', username: 'carol.mendes', timestamp: new Date(Date.now() - 5 * 3600_000).toISOString(), likeCount: 4, hidden: false, replies: [] },
            { id: 'demo-c2', text: 'Qual o prazo de entrega para Curitiba?', username: 'rafa_souza', timestamp: new Date(Date.now() - 9 * 3600_000).toISOString(), likeCount: 1, hidden: false, replies: [] },
            { id: 'demo-c3', text: 'Sigam @promo.facil para ganhar seguidores!!!', username: 'promo.facil', timestamp: new Date(Date.now() - 20 * 3600_000).toISOString(), likeCount: 0, hidden: false, replies: [] },
          ]
        : [
            { id: `${mediaId}-c1`, text: 'Lindo demais!', username: 'ana.paula', timestamp: new Date(Date.now() - 30 * 3600_000).toISOString(), likeCount: 2, hidden: false, replies: [] },
          ];
    return base
      .filter((c) => !this.deleted.has(c.id))
      .map((c) => ({ ...c, hidden: this.hidden.has(c.id), replies: (this.extra.get(c.id) ?? []).filter((x) => !this.deleted.has(x.id)) }));
  }

  async reply(_t: string, commentId: string, message: string) {
    const id = `${commentId}-r${(this.extra.get(commentId)?.length ?? 0) + 1}`;
    this.extra.set(commentId, [
      ...(this.extra.get(commentId) ?? []),
      { id, text: message, username: 'loja.demonstracao', timestamp: new Date().toISOString(), likeCount: 0, hidden: false },
    ]);
    return { id };
  }

  async hide(_t: string, commentId: string, hide: boolean) {
    if (hide) this.hidden.add(commentId);
    else this.hidden.delete(commentId);
  }

  async deleteComment(_t: string, commentId: string) {
    this.deleted.add(commentId);
  }
}
