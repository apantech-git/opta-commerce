import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import type { Response } from 'express';
import type { Model } from 'mongoose';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { apiError, notFound } from '../common/errors.js';
import { oid } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import type { Env } from '../config/env.js';
import { SecretBox } from '../payments/secret-box.js';
import { type IgComment, type IgMedia, type IgMediaInsights, InstagramClient, InstagramError } from './instagram.client.js';
import { SOCIAL_ACCOUNT_MODEL, SOCIAL_SNAPSHOT_MODEL, type SocialAccount, type SocialSnapshot } from './social.schema.js';

/** Quanto tempo as respostas da Meta ficam guardadas (poupa o limite de consultas). */
const CACHE_MS = 10 * 60_000;
/** De quanto em quanto tempo a API renova tokens e tira o retrato diário. */
const SWEEP_EVERY_MS = 3 * 60 * 60_000;
/** Renova o token quando faltam menos de 15 dias (ele dura 60). */
const REFRESH_BEFORE_MS = 15 * 86_400_000;
const STATE_TTL_MS = 10 * 60_000;
const CALLBACK_PATH = '/v1/public/instagram/callback';

const periodQuery = z.object({ days: z.coerce.number().pipe(z.union([z.literal(7), z.literal(30)])).default(30) });
const mediaQuery = z.object({ after: z.string().trim().max(200).optional() });
const igId = z.string().trim().regex(/^[\w-]{1,80}$/, 'Identificador inválido.');
const replySchema = z.object({ message: z.string().trim().min(1, 'Escreva a resposta.').max(2200) });
const hideSchema = z.object({ hidden: z.boolean() });
const callbackQuery = z.object({
  code: z.string().max(2000).optional(),
  state: z.string().max(2000).optional(),
  error: z.string().max(200).optional(),
  error_reason: z.string().max(200).optional(),
});

type State = { s: string; u: string; e: number; n: string };

/** Dia AAAA-MM-DD no horário de Brasília. */
const dayIn = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
/** Meia-noite de Brasília (03:00 UTC) do dia de `d`. */
const brMidnight = (d: Date) => new Date(`${dayIn(d)}T03:00:00.000Z`);

/**
 * Redes sociais da loja (por enquanto, Instagram): conexão pela conta
 * profissional, números da conta, posts com desempenho e comentários.
 * Tudo é lido na hora da Meta (com um cache curto); só o retrato diário de
 * seguidores fica guardado, para o histórico de crescimento.
 */
@Injectable()
export class SocialService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Redes sociais');
  private readonly box: SecretBox;
  private readonly stateKey: Buffer;
  private readonly cache = new Map<string, { at: number; value: unknown }>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectModel(SOCIAL_ACCOUNT_MODEL) private readonly accounts: Model<SocialAccount>,
    @InjectModel(SOCIAL_SNAPSHOT_MODEL) private readonly snapshots: Model<SocialSnapshot>,
    private readonly ig: InstagramClient,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.box = new SecretBox(config.get('PAYMENTS_SECRET', { infer: true }), config.get('JWT_SECRET', { infer: true }), 'opta-social-tokens-v1');
    this.stateKey = createHmac('sha256', config.get('JWT_SECRET', { infer: true })).update('instagram-oauth-state').digest();
  }

  onModuleInit() {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.timer = setInterval(() => void this.sweep().catch((err) => this.log.error(`Varredura: ${(err as Error).message}`)), SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- Conexão ----------

  async status(storeId: string) {
    const acc = await this.accounts.findOne({ storeId, provider: 'instagram' }).lean();
    return {
      available: this.ig.enabled(),
      demo: this.ig.demo(),
      account: acc ? this.accountView(acc as SocialAccount) : null,
    };
  }

  /** Endereço do Instagram onde o dono autoriza (o painel abre na mesma aba). */
  connectUrl(user: AuthUser, now = new Date()) {
    if (!this.ig.enabled()) throw apiError(409, 'INSTAGRAM_UNAVAILABLE', 'A conexão com o Instagram ainda não está disponível na Opta.');
    const state = this.sign({ s: user.storeId, u: user.id, e: now.getTime() + STATE_TTL_MS, n: randomBytes(8).toString('base64url') });
    return { url: this.ig.authorizeUrl(state, this.redirectUri()) };
  }

  /** Volta do Instagram: troca o código pelo token, guarda a conta e leva de volta ao painel. */
  async callback(q: z.infer<typeof callbackQuery>, now = new Date()): Promise<string> {
    const back = (params: Record<string, string>) => `${this.dashboardUrl()}/redes-sociais?${new URLSearchParams(params)}`;
    const state = q.state ? this.readState(q.state, now) : null;
    if (!state) return back({ erro: 'expirou' });
    if (q.error || !q.code) return back({ erro: q.error_reason === 'user_denied' || q.error === 'access_denied' ? 'negado' : 'falhou' });

    try {
      const token = await this.ig.exchange(q.code, this.redirectUri());
      const profile = await this.ig.profile(token.token);
      if (profile.accountType && !['BUSINESS', 'MEDIA_CREATOR', 'CREATOR'].includes(profile.accountType.toUpperCase())) {
        return back({ erro: 'pessoal' });
      }
      const other = await this.accounts.findOne({ provider: 'instagram', externalId: profile.id }).setOptions({ crossTenant: true }).select('storeId').lean();
      if (other && String(other.storeId) !== state.s) return back({ erro: 'outra-loja' });

      const acc = await this.accounts
        .findOneAndUpdate(
          { storeId: state.s, provider: 'instagram' },
          {
            $set: {
              externalId: profile.id,
              username: profile.username,
              name: profile.name,
              pictureUrl: profile.pictureUrl,
              accountType: profile.accountType,
              followersCount: profile.followersCount,
              followsCount: profile.followsCount,
              mediaCount: profile.mediaCount,
              permissions: token.permissions,
              tokenSealed: this.box.seal(token.token),
              tokenExpiresAt: token.expiresAt,
              tokenRefreshedAt: now,
              status: 'active',
              connectedBy: oid(state.u),
              connectedAt: now,
              syncedAt: now,
            },
          },
          { upsert: true, returnDocument: 'after' },
        )
        .lean();
      this.clearCache(state.s);
      await this.snapshot(acc as SocialAccount, profile.followersCount, profile.mediaCount, now);
      return back({ conectado: '1' });
    } catch (err) {
      this.log.warn(`Loja ${state.s}: conexão com o Instagram falhou (${(err as Error).message}).`);
      return back({ erro: 'falhou' });
    }
  }

  async disconnect(storeId: string) {
    const acc = await this.accounts.findOne({ storeId, provider: 'instagram' }).lean();
    if (!acc) return;
    await this.snapshots.deleteMany({ storeId, accountId: acc._id });
    await this.accounts.deleteOne({ storeId, _id: acc._id });
    this.clearCache(storeId);
  }

  // ---------- Números ----------

  /** Números da conta no período (7 ou 30 dias, até ontem) e a série de alcance e de seguidores. */
  async overview(storeId: string, days: number, now = new Date()) {
    return this.cached(storeId, `overview:${days}:${dayIn(now)}`, async () => {
      const { acc, token } = await this.use(storeId);
      const until = brMidnight(now);
      const since = new Date(until.getTime() - days * 86_400_000);
      const prevSince = new Date(since.getTime() - days * 86_400_000);
      const [profile, totals, previous, reach] = await this.call(storeId, () =>
        Promise.all([
          this.ig.profile(token),
          this.ig.accountTotals(token, acc.externalId, since, until),
          this.ig.accountTotals(token, acc.externalId, prevSince, since),
          this.ig.reachByDay(token, acc.externalId, since, until),
        ]),
      );
      await this.accounts.updateOne(
        { storeId, _id: acc._id },
        { $set: { username: profile.username, name: profile.name, pictureUrl: profile.pictureUrl, followersCount: profile.followersCount, followsCount: profile.followsCount, mediaCount: profile.mediaCount, syncedAt: now } },
      );
      await this.snapshot(acc, profile.followersCount, profile.mediaCount, now);
      const snaps = await this.snapshots
        .find({ storeId, accountId: acc._id, day: { $gte: dayIn(new Date(since.getTime() - 86_400_000)) } })
        .sort({ day: 1 })
        .select('day followersCount')
        .lean();
      const first = snaps[0];
      return {
        days,
        since: dayIn(since),
        until: dayIn(new Date(until.getTime() - 86_400_000)),
        followers: {
          count: profile.followersCount,
          /** Diferença desde o primeiro retrato do período (null: a conta foi conectada há pouco). */
          change: first && first.day <= dayIn(since) ? profile.followersCount - first.followersCount : null,
          series: snaps.map((s) => ({ date: s.day, value: s.followersCount })),
        },
        totals,
        previous,
        reachByDay: reach,
      };
    });
  }

  /** Posts e reels recentes com o desempenho de cada um. */
  async media(storeId: string, after?: string) {
    return this.cached(storeId, `media:${after ?? ''}`, async () => {
      const { acc, token } = await this.use(storeId);
      const page = await this.call(storeId, () => this.ig.media(token, acc.externalId, after));
      const insights = await this.call(storeId, () => mapLimit(page.items, 4, (m) => this.ig.mediaInsights(token, m)));
      return { items: page.items.map((m, i) => this.mediaView(m, insights[i] ?? null)), next: page.next };
    });
  }

  async comments(storeId: string, mediaId: string) {
    const { token } = await this.use(storeId);
    const list = await this.call(storeId, () => this.ig.comments(token, mediaId));
    return { items: list.map((c) => this.commentView(c)) };
  }

  async reply(storeId: string, commentId: string, message: string) {
    const { token } = await this.use(storeId);
    const res = await this.call(storeId, () => this.ig.reply(token, commentId, message));
    this.clearCache(storeId);
    return res;
  }

  async hide(storeId: string, commentId: string, hidden: boolean) {
    const { token } = await this.use(storeId);
    await this.call(storeId, () => this.ig.hide(token, commentId, hidden));
    return { hidden };
  }

  async deleteComment(storeId: string, commentId: string) {
    const { token } = await this.use(storeId);
    await this.call(storeId, () => this.ig.deleteComment(token, commentId));
    this.clearCache(storeId);
  }

  // ---------- Manutenção ----------

  /** Renova tokens perto de vencer e tira o retrato diário de cada conta (todas as lojas: exceção consciente ao filtro). */
  async sweep(now = new Date()) {
    const list = await this.accounts.find({ status: 'active' }).setOptions({ crossTenant: true }).select('+tokenSealed').limit(500).lean();
    let refreshed = 0;
    for (const raw of list) {
      const acc = raw as SocialAccount;
      const storeId = String(acc.storeId);
      try {
        let token = this.box.open(acc.tokenSealed);
        const age = now.getTime() - acc.tokenRefreshedAt.getTime();
        if (acc.tokenExpiresAt.getTime() - now.getTime() < REFRESH_BEFORE_MS && age > 86_400_000) {
          const fresh = await this.ig.refresh(token);
          token = fresh.token;
          await this.accounts.updateOne(
            { storeId, _id: acc._id },
            { $set: { tokenSealed: this.box.seal(fresh.token), tokenExpiresAt: fresh.expiresAt, tokenRefreshedAt: now } },
          );
          refreshed++;
        }
        const has = await this.snapshots.exists({ storeId, accountId: acc._id, day: dayIn(now) });
        if (!has) {
          const p = await this.ig.profile(token);
          await this.accounts.updateOne({ storeId, _id: acc._id }, { $set: { followersCount: p.followersCount, mediaCount: p.mediaCount, syncedAt: now } });
          await this.snapshot(acc, p.followersCount, p.mediaCount, now);
        }
      } catch (err) {
        if (err instanceof InstagramError && err.expired) await this.markExpired(storeId);
        else this.log.warn(`Loja ${storeId}: manutenção do Instagram falhou (${(err as Error).message}).`);
      }
    }
    return { accounts: list.length, refreshed };
  }

  // ---------- Interno ----------

  /** Conta ativa e o token aberto (ou um erro claro para o painel). */
  private async use(storeId: string) {
    const acc = (await this.accounts.findOne({ storeId, provider: 'instagram' }).select('+tokenSealed').lean()) as SocialAccount | null;
    if (!acc) throw notFound('Nenhuma conta do Instagram conectada.');
    if (acc.status === 'expired') throw apiError(409, 'INSTAGRAM_EXPIRED', 'O acesso ao Instagram venceu. Conecte a conta de novo.');
    return { acc, token: this.box.open(acc.tokenSealed) };
  }

  /** Chamada à Meta: token vencido marca a conta para reconectar; os erros viram respostas do painel. */
  private async call<T>(storeId: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof InstagramError) {
        if (err.expired) {
          await this.markExpired(storeId);
          throw apiError(409, 'INSTAGRAM_EXPIRED', err.message);
        }
        throw apiError(err.status === 429 ? 429 : 502, 'INSTAGRAM', err.message);
      }
      throw err;
    }
  }

  private async markExpired(storeId: string) {
    await this.accounts.updateOne({ storeId, provider: 'instagram' }, { $set: { status: 'expired' } });
    this.clearCache(storeId);
  }

  private async snapshot(acc: Pick<SocialAccount, '_id' | 'storeId'>, followersCount: number, mediaCount: number, now: Date) {
    await this.snapshots.updateOne(
      { storeId: acc.storeId, accountId: acc._id, day: dayIn(now) },
      { $set: { followersCount, mediaCount } },
      { upsert: true },
    );
  }

  private async cached<T>(storeId: string, key: string, load: () => Promise<T>): Promise<T> {
    const k = `${storeId}:${key}`;
    const hit = this.cache.get(k);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
    const value = await load();
    this.cache.set(k, { at: Date.now(), value });
    if (this.cache.size > 2000) this.cache.delete(this.cache.keys().next().value!);
    return value;
  }

  private clearCache(storeId: string) {
    for (const k of this.cache.keys()) if (k.startsWith(`${storeId}:`)) this.cache.delete(k);
  }

  private accountView(a: SocialAccount) {
    return {
      provider: 'instagram' as const,
      username: a.username,
      name: a.name,
      pictureUrl: a.pictureUrl ?? null,
      followersCount: a.followersCount,
      followsCount: a.followsCount,
      mediaCount: a.mediaCount,
      status: a.status,
      connectedAt: a.connectedAt,
      syncedAt: a.syncedAt ?? null,
      canModerate: a.permissions.includes('instagram_business_manage_comments'),
    };
  }

  private mediaView(m: IgMedia, ins: IgMediaInsights | null) {
    return {
      id: m.id,
      kind: m.kind,
      reel: m.product === 'REELS' || (m.product == null && m.kind === 'VIDEO'),
      caption: m.caption,
      image: m.kind === 'VIDEO' ? (m.thumbnailUrl ?? null) : (m.mediaUrl ?? m.thumbnailUrl ?? null),
      permalink: m.permalink,
      timestamp: m.timestamp,
      likes: m.likeCount,
      comments: m.commentsCount,
      insights: ins,
    };
  }

  private commentView(c: IgComment) {
    return {
      id: c.id,
      text: c.text,
      username: c.username,
      timestamp: c.timestamp,
      likes: c.likeCount,
      hidden: c.hidden,
      replies: c.replies.map((r) => ({ id: r.id, text: r.text, username: r.username, timestamp: r.timestamp, likes: r.likeCount, hidden: r.hidden })),
    };
  }

  private redirectUri() {
    return `${this.config.get('PUBLIC_URL', { infer: true }).replace(/\/$/, '')}${CALLBACK_PATH}`;
  }

  private dashboardUrl() {
    const set = this.config.get('DASHBOARD_URL', { infer: true });
    if (set) return set.replace(/\/$/, '');
    return this.config.get('NODE_ENV', { infer: true }) === 'production'
      ? this.config.get('PUBLIC_URL', { infer: true }).replace(/\/$/, '')
      : 'http://localhost:5173';
  }

  private sign(state: State) {
    const body = Buffer.from(JSON.stringify(state)).toString('base64url');
    return `${body}.${createHmac('sha256', this.stateKey).update(body).digest('base64url')}`;
  }

  private readState(raw: string, now: Date): State | null {
    const [body, sig] = raw.split('.');
    if (!body || !sig) return null;
    const expected = createHmac('sha256', this.stateKey).update(body).digest();
    const got = Buffer.from(sig, 'base64url');
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
    try {
      const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as State;
      return s.e > now.getTime() && /^[a-f\d]{24}$/i.test(s.s) && /^[a-f\d]{24}$/i.test(s.u) ? s : null;
    } catch {
      return null;
    }
  }
}

/** `fn` em cada item, no máximo `limit` de cada vez (poupa o limite de consultas da Meta). */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}

@Controller('social/instagram')
export class SocialController {
  constructor(private readonly social: SocialService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  status(@CurrentUser() user: AuthUser) {
    return this.social.status(user.storeId);
  }

  @Post('connect')
  @HttpCode(200)
  @Can(StorePolicy, 'manage')
  connect(@CurrentUser() user: AuthUser) {
    return this.social.connectUrl(user);
  }

  @Delete()
  @HttpCode(204)
  @Can(StorePolicy, 'manage')
  async disconnect(@CurrentUser() user: AuthUser) {
    await this.social.disconnect(user.storeId);
  }

  @Get('overview')
  @Can(StorePolicy, 'operate')
  overview(@CurrentUser() user: AuthUser, @Query({ schema: periodQuery }) q: z.infer<typeof periodQuery>) {
    return this.social.overview(user.storeId, q.days);
  }

  @Get('media')
  @Can(StorePolicy, 'operate')
  media(@CurrentUser() user: AuthUser, @Query({ schema: mediaQuery }) q: z.infer<typeof mediaQuery>) {
    return this.social.media(user.storeId, q.after);
  }

  @Get('media/:id/comments')
  @Can(StorePolicy, 'operate')
  comments(@CurrentUser() user: AuthUser, @Param('id', { schema: igId }) id: string) {
    return this.social.comments(user.storeId, id);
  }

  @Post('comments/:id/replies')
  @Can(StorePolicy, 'operate')
  reply(@CurrentUser() user: AuthUser, @Param('id', { schema: igId }) id: string, @Body({ schema: replySchema }) dto: z.infer<typeof replySchema>) {
    return this.social.reply(user.storeId, id, dto.message);
  }

  @Post('comments/:id/hide')
  @HttpCode(200)
  @Can(StorePolicy, 'operate')
  hide(@CurrentUser() user: AuthUser, @Param('id', { schema: igId }) id: string, @Body({ schema: hideSchema }) dto: z.infer<typeof hideSchema>) {
    return this.social.hide(user.storeId, id, dto.hidden);
  }

  @Delete('comments/:id')
  @HttpCode(204)
  @Can(StorePolicy, 'operate')
  async remove(@CurrentUser() user: AuthUser, @Param('id', { schema: igId }) id: string) {
    await this.social.deleteComment(user.storeId, id);
  }
}

@Public()
@Controller('public/instagram')
export class InstagramCallbackController {
  constructor(private readonly social: SocialService) {}

  @Get('callback')
  async callback(@Query({ schema: callbackQuery }) q: z.infer<typeof callbackQuery>, @Res() res: Response) {
    res.redirect(302, await this.social.callback(q));
  }
}

