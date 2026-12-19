import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { PasswordHasher, Public } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Cookies,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Injectable,
  Logger,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { storeHost } from '@opta/shared';
import type { Response } from 'express';
import type { Model } from 'mongoose';
import { z } from 'zod';
import { apiError, conflict, isDuplicateKey, notFound } from '../common/errors.js';
import type { Env } from '../config/env.js';
import { CUSTOMER_MODEL, type Customer, ORDER_MODEL, type Order } from '../orders/orders.schemas.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';
import { SUBSCRIPTION_MODEL, type Subscription } from '../subscriptions/subscription.schema.js';
import {
  CUSTOMER_SESSION_MODEL,
  CUSTOMER_TICKET_MODEL,
  type CustomerSession,
  type CustomerTicket,
  SOCIAL_PROVIDERS,
  type SocialProvider,
} from './account.schemas.js';
import { SocialLogin } from './social.js';

/** Versão dos termos de uso e da política de privacidade das lojas (muda quando o texto muda). */
export const TERMS_VERSION = '2026-12-18';
export const SESSION_DAYS = 30;
const TICKET_MINUTES = 10;
/** Cabeçalho com o código da sessão do cliente (a loja lê do cookie dela e repassa). */
export const SESSION_HEADER = 'x-customer-session';
/** Cookie, no endereço da API, que amarra a ida ao Google/Facebook à volta (contra CSRF). */
const NONCE_COOKIE = 'opta_oauth';
const OAUTH_PATH = '/v1/public/customer-auth';

const email = z.email('Confira o e-mail.').trim().toLowerCase().max(160);
const acceptTerms = z.literal(true, { error: 'Para criar a conta, aceite os termos de uso e a política de privacidade.' });
const code = z.string().trim().regex(/^[\w-]{20,64}$/, 'Código inválido.');

export const signupSchema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome.').max(120),
  email,
  password: z.string().min(8, 'A senha precisa de pelo menos 8 caracteres.').max(200),
  acceptTerms,
  marketingOptIn: z.boolean().default(false),
});
export const loginSchema = z.object({ email, password: z.string().min(1, 'Informe a senha.').max(200) });
export const redeemSchema = z.object({ code });
export const completeSchema = z.object({ ticket: code, acceptTerms, marketingOptIn: z.boolean().default(false) });
const slugParam = z.string().trim().toLowerCase().max(120);
const providerParam = z.enum(SOCIAL_PROVIDERS);
const startQuery = z.object({
  store: slugParam,
  origin: z.string().max(200),
  next: z.string().max(300).default('/'),
});
const callbackQuery = z.object({
  code: z.string().max(2000).optional(),
  state: z.string().max(2000).default(''),
  error: z.string().max(200).optional(),
});

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const newCode = () => randomBytes(32).toString('base64url');
/** Caminho interno da loja para voltar depois do login: só "/algo", nunca outro site. */
const safeNext = (v: string) => (/^\/(?![/\\])[^\s]*$/.test(v) ? v : '/');

const invalidCredentials = () => apiError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
const loggedOut = () => apiError(HttpStatus.UNAUTHORIZED, 'LOGIN_REQUIRED', 'Entre na sua conta para continuar.');

type State = { p: SocialProvider; s: string; o: string; n: string; k: string; e: number };

/** Perfil do cliente como a loja mostra em "Minha conta" e usa para preencher a compra. */
function toProfile(c: Customer) {
  const providers = [
    ...(c.passwordHash ? ['email'] : []),
    ...(c.googleId ? ['google'] : []),
    ...(c.facebookId ? ['facebook'] : []),
  ];
  return {
    id: String(c._id),
    name: c.name,
    email: c.email,
    phone: c.phone ?? '',
    document: c.document ?? '',
    address: c.address ?? null,
    marketingOptIn: !!c.marketingOptIn,
    providers,
    createdAt: c.accountCreatedAt ?? null,
  };
}

function formatDocument(doc: string | null | undefined) {
  const d = (doc ?? '').replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return '';
}

/**
 * Conta do cliente na loja virtual: cadastro por e-mail ou login com Google e
 * Facebook. A conta mora no próprio cadastro de clientes da loja, então o
 * lojista vê no Dashboard quem tem conta. Cada loja tem as suas contas: o
 * mesmo e-mail em duas lojas são dois cadastros independentes.
 */
@Injectable()
export class AccountsService {
  private readonly log = new Logger('Accounts');
  private readonly stateKey: Buffer;

  constructor(
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(CUSTOMER_MODEL) private readonly customers: Model<Customer>,
    @InjectModel(ORDER_MODEL) private readonly orders: Model<Order>,
    @InjectModel(CUSTOMER_SESSION_MODEL) private readonly sessions: Model<CustomerSession>,
    @InjectModel(CUSTOMER_TICKET_MODEL) private readonly tickets: Model<CustomerTicket>,
    @InjectModel(SUBSCRIPTION_MODEL) private readonly subscriptions: Model<Subscription>,
    private readonly hasher: PasswordHasher,
    private readonly social: SocialLogin,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.stateKey = createHmac('sha256', config.get('JWT_SECRET', { infer: true })).update('customer-oauth-state').digest();
  }

  private async store(slug: string) {
    const store = await this.stores.findOne({ slug }).lean();
    if (!store || store.status === 'suspended') throw notFound('Loja não encontrada.');
    return store;
  }

  /** Como entrar nesta loja e os dados da loja para os termos e a política de privacidade. */
  async info(slug: string) {
    const store = await this.store(slug);
    const base = this.config.get('PUBLIC_URL', { infer: true }).replace(/\/$/, '');
    return {
      providers: this.social.enabled(),
      socialStartUrl: `${base}${OAUTH_PATH}`,
      termsVersion: TERMS_VERSION,
      store: {
        name: store.name,
        legalName: store.legalName ?? '',
        document: formatDocument(store.document),
        email: store.email ?? '',
        whatsapp: store.whatsapp ?? '',
        city: store.address?.city ? `${store.address.city} - ${store.address.state ?? ''}`.trim() : '',
      },
    };
  }

  // ---------- E-mail e senha ----------

  async signup(slug: string, dto: z.infer<typeof signupSchema>, now = new Date()) {
    const store = await this.store(slug);
    const storeId = String(store._id);
    const passwordHash = await this.hasher.hash(dto.password);
    let customer: Customer | null;
    try {
      // Quem já comprou sem conta (mesmo e-mail) ganha a conta no mesmo cadastro, com o histórico.
      customer = (await this.customers
        .findOneAndUpdate(
          { storeId, email: dto.email, accountCreatedAt: { $exists: false } },
          {
            $set: {
              name: dto.name,
              passwordHash,
              accountCreatedAt: now,
              termsAcceptedAt: now,
              termsVersion: TERMS_VERSION,
              lastLoginAt: now,
              ...(dto.marketingOptIn && { marketingOptIn: true }),
            },
          },
          { upsert: true, returnDocument: 'after' },
        )
        .lean()) as Customer | null;
    } catch (err) {
      // Já existe conta com esse e-mail: a inserção bate no índice único (loja + e-mail).
      if (isDuplicateKey(err)) {
        throw conflict('EMAIL_TAKEN', 'Já existe uma conta com esse e-mail nesta loja. Entre com ela.', { email: 'Já cadastrado.' });
      }
      throw err;
    }
    return this.openSession(storeId, { ...customer!, passwordHash }, now);
  }

  async login(slug: string, dto: z.infer<typeof loginSchema>, now = new Date()) {
    const store = await this.store(slug);
    const storeId = String(store._id);
    const found = (await this.customers.findOne({ storeId, email: dto.email }).select('+passwordHash').lean()) as Customer | null;
    // verify() roda mesmo sem cadastro: o tempo de resposta não revela quem é cliente.
    const ok = await this.hasher.verify(dto.password, found?.passwordHash ?? undefined);
    if (!ok || !found?.accountCreatedAt) throw invalidCredentials();
    await this.customers.updateOne({ storeId, _id: found._id }, { $set: { lastLoginAt: now } });
    return this.openSession(storeId, found, now);
  }

  // ---------- Sessão ----------

  private async openSession(storeId: string, customer: Customer, now: Date) {
    const token = newCode();
    const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
    await this.sessions.create({ storeId, customerId: customer._id, tokenHash: sha256(token), expiresAt });
    return { token, expiresAt, customer: toProfile(customer) };
  }

  /** Cliente da sessão, ou null (sem sessão, vencida, de outra loja ou conta excluída). */
  async customerOf(storeId: string, token: string | undefined, now = new Date()): Promise<Customer | null> {
    if (!token || token.length > 100) return null;
    const session = await this.sessions.findOne({ storeId, tokenHash: sha256(token), expiresAt: { $gt: now } }).lean();
    if (!session) return null;
    const customer = (await this.customers
      .findOne({ storeId, _id: session.customerId, accountCreatedAt: { $exists: true } })
      .select('+passwordHash')
      .lean()) as Customer | null;
    return customer;
  }

  /** Para a finalização da compra: a loja e o cliente logado (ou 401). */
  async requireCustomer(storeId: string, token: string | undefined) {
    const customer = await this.customerOf(storeId, token);
    if (!customer) throw loggedOut();
    return customer;
  }

  /** A loja e o cliente logado, ou 401 (também usado pelas conversas do site). */
  async session(slug: string, token: string | undefined) {
    const store = await this.store(slug);
    const storeId = String(store._id);
    const customer = await this.customerOf(storeId, token);
    if (!customer) throw loggedOut();
    return { store, storeId, customer };
  }

  async me(slug: string, token: string | undefined) {
    const { customer } = await this.session(slug, token);
    return toProfile(customer);
  }

  /**
   * Pedidos feitos com a conta. Os anteriores ao cadastro (compras sem conta
   * com o mesmo e-mail) ficam de fora: o e-mail não foi confirmado, então
   * criar uma conta com ele não pode mostrar compras de outra pessoa.
   */
  async ordersOf(slug: string, token: string | undefined) {
    const { storeId, customer } = await this.session(slug, token);
    const orders = await this.orders
      .find({ storeId, customerId: customer._id, placedAt: { $gte: customer.accountCreatedAt } })
      .sort({ placedAt: -1 })
      .limit(50)
      .select('number status placedAt totalCents items.quantity accessToken')
      .lean();
    return {
      items: orders.map((o) => ({
        id: String(o._id),
        number: o.number,
        status: o.status,
        placedAt: o.placedAt,
        totalCents: o.totalCents,
        itemsCount: o.items.reduce((n, i) => n + i.quantity, 0),
        token: o.accessToken ?? null,
      })),
    };
  }

  async logout(slug: string, token: string | undefined) {
    if (!token || token.length > 100) return;
    const store = await this.store(slug);
    await this.sessions.deleteOne({ storeId: store._id, tokenHash: sha256(token) });
  }

  /**
   * Exclusão da conta (LGPD): tira login, senha e vínculos sociais e encerra as
   * sessões. Os pedidos ficam (a loja precisa deles por obrigação fiscal);
   * sem pedido nenhum, o cadastro sai inteiro.
   */
  async deleteAccount(slug: string, token: string | undefined) {
    const { storeId, customer } = await this.session(slug, token);
    // Assinatura ativa continuaria cobrando sem a cliente conseguir entrar para cancelar.
    const subscribed = await this.subscriptions.exists({ storeId, customerId: customer._id, status: { $in: ['pending', 'active', 'past_due'] } });
    if (subscribed) {
      throw apiError(HttpStatus.CONFLICT, 'ACTIVE_SUBSCRIPTION', 'Cancele suas assinaturas em Minha conta antes de excluir a conta.');
    }
    const hasOrders = await this.orders.exists({ storeId, customerId: customer._id });
    if (hasOrders) {
      await this.customers.updateOne(
        { storeId, _id: customer._id },
        {
          $unset: { passwordHash: 1, googleId: 1, facebookId: 1, accountCreatedAt: 1, termsAcceptedAt: 1, termsVersion: 1, lastLoginAt: 1 },
          $set: { marketingOptIn: false },
        },
      );
    } else {
      await this.customers.deleteOne({ storeId, _id: customer._id });
    }
    await this.sessions.deleteMany({ storeId, customerId: customer._id });
  }

  // ---------- Google e Facebook ----------

  private sign(state: State) {
    const body = Buffer.from(JSON.stringify(state)).toString('base64url');
    const sig = createHmac('sha256', this.stateKey).update(body).digest('base64url');
    return `${body}.${sig}`;
  }

  private readState(raw: string, now: Date): State | null {
    const [body, sig] = raw.split('.');
    if (!body || !sig) return null;
    const expected = createHmac('sha256', this.stateKey).update(body).digest();
    const got = Buffer.from(sig, 'base64url');
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
    try {
      const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as State;
      return s.e > now.getTime() ? s : null;
    } catch {
      return null;
    }
  }

  /**
   * Para onde a pessoa volta: só o endereço da própria loja na plataforma
   * (em desenvolvimento, também o localhost). Nada de redirecionar para fora.
   */
  allowedOrigin(slug: string, origin: string) {
    let u: URL;
    try {
      u = new URL(origin);
    } catch {
      return false;
    }
    if (u.origin !== origin) return false;
    if (u.protocol === 'https:' && u.hostname === storeHost(slug)) return true;
    const dev = this.config.get('NODE_ENV', { infer: true }) !== 'production';
    return dev && u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  }

  private redirectUri(provider: SocialProvider) {
    return `${this.config.get('PUBLIC_URL', { infer: true }).replace(/\/$/, '')}${OAUTH_PATH}/${provider}/callback`;
  }

  /** Começo do login social: confere loja e volta, e manda para o provedor. */
  async start(provider: SocialProvider, q: z.infer<typeof startQuery>, now = new Date()) {
    if (!this.social.enabled().includes(provider)) throw notFound('Esse login não está disponível.');
    const store = await this.store(q.store);
    if (!this.allowedOrigin(store.slug, q.origin)) throw apiError(HttpStatus.BAD_REQUEST, 'BAD_ORIGIN', 'Endereço de retorno inválido.');
    const nonce = newCode();
    const state = this.sign({ p: provider, s: store.slug, o: q.origin, n: safeNext(q.next), k: nonce, e: now.getTime() + TICKET_MINUTES * 60_000 });
    return { nonce, url: this.social.authorizeUrl(provider, state, this.redirectUri(provider)) };
  }

  /** Endereço da loja para onde a volta leva (com `loja=`, que só vale em desenvolvimento). */
  private back(s: State, path: string, params: Record<string, string>) {
    const q = new URLSearchParams({ ...params, volta: s.n, loja: s.s });
    return `${s.o}${path}?${q}`;
  }

  /**
   * Volta do provedor. Conta que já existe (pelo id do provedor, ou pelo
   * e-mail confirmado) recebe um código de login; conta nova vai para a
   * página de aceite dos termos, e só então é criada.
   */
  async callback(provider: SocialProvider, q: z.infer<typeof callbackQuery>, nonce: string | undefined, now = new Date()): Promise<string | null> {
    const s = this.readState(q.state, now);
    if (!s || s.p !== provider || !nonce || s.k.length !== nonce.length || !timingSafeEqual(Buffer.from(s.k), Buffer.from(nonce))) return null;
    if (q.error || !q.code) return this.back(s, '/entrar', { erro: 'cancelado' });

    try {
      const store = await this.store(s.s);
      const storeId = String(store._id);
      const profile = await this.social.profile(provider, q.code, this.redirectUri(provider));
      if (!profile.email || !profile.emailVerified) return this.back(s, '/entrar', { erro: 'sem-email' });
      const idField = provider === 'google' ? 'googleId' : 'facebookId';

      let customer = (await this.customers.findOne({ storeId, [idField]: profile.id, accountCreatedAt: { $exists: true } }).lean()) as Customer | null;
      if (!customer) {
        // Conta por e-mail que ainda não usou este provedor: o e-mail confirmado pelo Google/Facebook liga os dois.
        customer = (await this.customers
          .findOneAndUpdate(
            { storeId, email: profile.email, accountCreatedAt: { $exists: true } },
            { $set: { [idField]: profile.id } },
            { returnDocument: 'after' },
          )
          .lean()) as Customer | null;
      }

      const ticket = newCode();
      await this.tickets.create({
        storeId,
        kind: customer ? 'login' : 'signup',
        codeHash: sha256(ticket),
        customerId: customer?._id ?? null,
        provider,
        providerId: profile.id,
        email: profile.email,
        name: profile.name || profile.email.split('@')[0],
        expiresAt: new Date(now.getTime() + TICKET_MINUTES * 60_000),
      });
      return customer ? this.back(s, '/api/conta/retorno', { codigo: ticket }) : this.back(s, '/entrar/concluir', { ticket });
    } catch (err) {
      this.log.warn(`Login ${provider} na loja ${s.s}: ${(err as Error).message}`);
      return this.back(s, '/entrar', { erro: 'falhou' });
    }
  }

  /** Troca o código de login social (uso único) por uma sessão. */
  async redeem(slug: string, codeValue: string, now = new Date()) {
    const store = await this.store(slug);
    const storeId = String(store._id);
    const t = await this.tickets.findOneAndDelete({ storeId, codeHash: sha256(codeValue), kind: 'login', expiresAt: { $gt: now } }).lean();
    if (!t?.customerId) throw apiError(HttpStatus.UNAUTHORIZED, 'TICKET_EXPIRED', 'O login expirou. Tente entrar de novo.');
    const customer = (await this.customers
      .findOneAndUpdate({ storeId, _id: t.customerId, accountCreatedAt: { $exists: true } }, { $set: { lastLoginAt: now } }, { returnDocument: 'after' })
      .select('+passwordHash')
      .lean()) as Customer | null;
    if (!customer) throw apiError(HttpStatus.UNAUTHORIZED, 'TICKET_EXPIRED', 'O login expirou. Tente entrar de novo.');
    return this.openSession(storeId, customer, now);
  }

  /** Quem está criando a conta pelo Google/Facebook, para a página de aceite dos termos. */
  async ticketInfo(slug: string, ticket: string, now = new Date()) {
    const store = await this.store(slug);
    const t = await this.tickets.findOne({ storeId: store._id, codeHash: sha256(ticket), kind: 'signup', expiresAt: { $gt: now } }).lean();
    if (!t) throw notFound('O cadastro expirou. Tente de novo.');
    return { name: t.name, email: t.email, provider: t.provider };
  }

  /** Cria a conta do login social depois do aceite dos termos. */
  async completeSocial(slug: string, dto: z.infer<typeof completeSchema>, now = new Date()) {
    const store = await this.store(slug);
    const storeId = String(store._id);
    const t = await this.tickets.findOneAndDelete({ storeId, codeHash: sha256(dto.ticket), kind: 'signup', expiresAt: { $gt: now } }).lean();
    if (!t) throw notFound('O cadastro expirou. Tente de novo.');
    const idField = t.provider === 'google' ? 'googleId' : 'facebookId';
    // Se a conta surgiu nesse meio-tempo, só liga o provedor a ela.
    const existing = (await this.customers.findOne({ storeId, email: t.email, accountCreatedAt: { $exists: true } }).lean()) as Customer | null;
    const customer = (await this.customers
      .findOneAndUpdate(
        { storeId, email: t.email },
        existing
          ? { $set: { [idField]: t.providerId, lastLoginAt: now } }
          : {
              $set: {
                name: t.name,
                [idField]: t.providerId,
                accountCreatedAt: now,
                termsAcceptedAt: now,
                termsVersion: TERMS_VERSION,
                lastLoginAt: now,
                ...(dto.marketingOptIn && { marketingOptIn: true }),
              },
            },
        { upsert: true, returnDocument: 'after' },
      )
      .select('+passwordHash')
      .lean()) as Customer | null;
    return this.openSession(storeId, customer!, now);
  }
}

/** Rotas da conta do cliente, chamadas pela loja virtual (a sessão vem no cabeçalho). */
@Public()
@Controller('public/storefront/:slug/account')
export class StorefrontAccountController {
  constructor(private readonly accounts: AccountsService) {}

  @Get('info')
  info(@Param('slug', { schema: slugParam }) slug: string) {
    return this.accounts.info(slug);
  }

  @Post('signup')
  signup(@Param('slug', { schema: slugParam }) slug: string, @Body({ schema: signupSchema }) dto: z.infer<typeof signupSchema>) {
    return this.accounts.signup(slug, dto);
  }

  @Post('login')
  @HttpCode(200)
  login(@Param('slug', { schema: slugParam }) slug: string, @Body({ schema: loginSchema }) dto: z.infer<typeof loginSchema>) {
    return this.accounts.login(slug, dto);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Param('slug', { schema: slugParam }) slug: string, @Headers(SESSION_HEADER) token?: string) {
    await this.accounts.logout(slug, token);
  }

  @Get('me')
  me(@Param('slug', { schema: slugParam }) slug: string, @Headers(SESSION_HEADER) token?: string) {
    return this.accounts.me(slug, token);
  }

  @Delete('me')
  @HttpCode(204)
  async remove(@Param('slug', { schema: slugParam }) slug: string, @Headers(SESSION_HEADER) token?: string) {
    await this.accounts.deleteAccount(slug, token);
  }

  @Get('orders')
  orders(@Param('slug', { schema: slugParam }) slug: string, @Headers(SESSION_HEADER) token?: string) {
    return this.accounts.ordersOf(slug, token);
  }

  @Post('social/redeem')
  @HttpCode(200)
  redeem(@Param('slug', { schema: slugParam }) slug: string, @Body({ schema: redeemSchema }) dto: z.infer<typeof redeemSchema>) {
    return this.accounts.redeem(slug, dto.code);
  }

  @Get('social/ticket')
  ticket(@Param('slug', { schema: slugParam }) slug: string, @Query('t', { schema: code }) ticket: string) {
    return this.accounts.ticketInfo(slug, ticket);
  }

  @Post('social/complete')
  complete(@Param('slug', { schema: slugParam }) slug: string, @Body({ schema: completeSchema }) dto: z.infer<typeof completeSchema>) {
    return this.accounts.completeSocial(slug, dto);
  }
}

/**
 * Ida e volta do Google/Facebook. Fica no endereço da API (um só para todas
 * as lojas, o que os provedores exigem) e devolve a pessoa para a loja de origem.
 */
@Public()
@Controller('public/customer-auth/:provider')
export class CustomerAuthController {
  private readonly secure: boolean;

  constructor(
    private readonly accounts: AccountsService,
    config: ConfigService<Env, true>,
  ) {
    this.secure = config.get('NODE_ENV', { infer: true }) === 'production';
  }

  @Get('start')
  async start(
    @Param('provider', { schema: providerParam }) provider: SocialProvider,
    @Query({ schema: startQuery }) q: z.infer<typeof startQuery>,
    @Res() res: Response,
  ) {
    const { nonce, url } = await this.accounts.start(provider, q);
    res.cookie(NONCE_COOKIE, nonce, { httpOnly: true, secure: this.secure, sameSite: 'lax', path: OAUTH_PATH, maxAge: TICKET_MINUTES * 60_000 });
    res.redirect(302, url);
  }

  @Get('callback')
  async callback(
    @Param('provider', { schema: providerParam }) provider: SocialProvider,
    @Query({ schema: callbackQuery }) q: z.infer<typeof callbackQuery>,
    @Cookies(NONCE_COOKIE) nonce: string | undefined,
    @Res() res: Response,
  ) {
    const to = await this.accounts.callback(provider, q, nonce);
    res.clearCookie(NONCE_COOKIE, { path: OAUTH_PATH });
    if (!to) {
      res.status(400).type('text/plain; charset=utf-8').send('Este link de login expirou. Volte para a loja e tente entrar de novo.');
      return;
    }
    res.redirect(302, to);
  }
}
