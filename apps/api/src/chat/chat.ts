import { Public, CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Injectable, Logger, Param, Post, Query } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { storeHost } from '@opta/shared';
import type { Model, Types } from 'mongoose';
import { z } from 'zod';
import { AccountsService, SESSION_HEADER } from '../accounts/accounts.js';
import type { AuthUser } from '../common/auth-user.js';
import { apiError, notFound, unprocessable } from '../common/errors.js';
import { PlatformPolicy } from '../common/platform.policy.js';
import { escapeRegex, objectId, oid, type Page } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import type { Env } from '../config/env.js';
import { renderChatEmail } from '../mail/chat-email.js';
import { Mailer } from '../mail/mailer.js';
import { CUSTOMER_MODEL, type Customer, ORDER_MODEL, type Order } from '../orders/orders.schemas.js';
import { MEMBERSHIP_MODEL, type Membership } from '../stores/membership.schema.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';
import { USER_MODEL, type User } from '../users/user.schema.js';
import {
  CHAT_MESSAGE_MODEL,
  CHAT_TOPICS,
  type ChatAuthor,
  type ChatChannel,
  type ChatMessage,
  CONVERSATION_MODEL,
  type Conversation,
  TOPIC_LABEL,
} from './chat.schemas.js';

// ---------- Entrada ----------

const text = z.string().trim().min(1, 'Escreva a mensagem.').max(4000, 'A mensagem pode ter até 4.000 caracteres.');
export const startSchema = z.object({
  topic: z.enum(CHAT_TOPICS, { error: 'Escolha o tipo da mensagem.' }),
  subject: z.string().trim().min(3, 'Escreva o assunto.').max(120, 'O assunto pode ter até 120 caracteres.'),
  text,
  orderNumber: z.coerce.number().int().positive().nullish(),
});
export const replySchema = z.object({ text });
const statusFilter = z.enum(['open', 'closed', 'all']).default('all');
const page = { page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(30) };
export const inboxQuery = z.object({
  caixa: z.enum(['clientes', 'opta']).default('clientes'),
  status: statusFilter,
  busca: z.string().trim().max(80).default(''),
  ...page,
});
export const adminInboxQuery = z.object({
  status: statusFilter,
  busca: z.string().trim().max(80).default(''),
  loja: objectId.optional(),
  ...page,
});
const slugParam = z.string().trim().toLowerCase().max(120);

type StartDto = z.infer<typeof startSchema>;
type Author = { id: Types.ObjectId; name: string };

// ---------- Limites contra abuso ----------

/** Conversas novas por dia: por cliente na loja, e por loja com a Opta. */
const CUSTOMER_STARTS_PER_DAY = 5;
const STORE_STARTS_PER_DAY = 10;
/** Mensagens do cliente por hora, somando as conversas. */
const CUSTOMER_MESSAGES_PER_HOUR = 30;
/** Mensagens mostradas numa conversa (as mais recentes). */
const THREAD_LIMIT = 300;

const tooMany = (message: string) => apiError(HttpStatus.TOO_MANY_REQUESTS, 'TOO_MANY_MESSAGES', message);
const preview = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 140);

/** De que lado está quem lê: muda o contador de não lidas e quem é "eu" na conversa. */
type Viewer = 'customer' | 'store' | 'opta';

function conversationView(c: Conversation, viewer: Viewer, store?: Pick<Store, '_id' | 'name' | 'slug'> | null) {
  return {
    id: String(c._id),
    channel: c.channel as ChatChannel,
    topic: c.topic,
    topicLabel: TOPIC_LABEL[c.topic],
    subject: c.subject,
    status: c.status,
    orderNumber: c.orderNumber ?? null,
    customer: c.channel === 'customer' && viewer !== 'customer' ? { name: c.customerName, email: c.customerEmail } : null,
    openedBy: c.channel === 'support' && viewer !== 'customer' && c.openedBy ? { name: c.openedBy.name ?? '', email: c.openedBy.email ?? '' } : null,
    store: store ? { id: String(store._id), name: store.name, slug: store.slug } : null,
    lastMessageAt: c.lastMessageAt,
    lastMessageFrom: c.lastMessageFrom,
    lastMessagePreview: c.lastMessagePreview,
    messagesCount: c.messagesCount,
    unread: viewer === 'store' ? c.storeUnread : c.otherUnread,
    createdAt: c.createdAt,
  };
}
export type ConversationView = ReturnType<typeof conversationView>;

/**
 * Para o cliente, quem fala pela loja é a loja (o nome da pessoa da equipe fica
 * só no painel). Para a loja, a Opta aparece como "Opta".
 */
function messageView(m: ChatMessage, viewer: Viewer, storeName: string) {
  const mine = m.from === viewer;
  let authorName = m.authorName;
  if (viewer === 'customer' && m.from === 'store') authorName = storeName;
  return { id: String(m._id), from: m.from as ChatAuthor, authorName, text: m.text, createdAt: m.createdAt, mine };
}

/**
 * Conversas do painel e do site: cliente com a loja, e loja com a Opta.
 * Cada mensagem nova manda um aviso por e-mail para o outro lado, se ele já
 * tinha lido tudo (quem tem mensagem esperando já foi avisado da primeira).
 */
@Injectable()
export class ChatService {
  private readonly log = new Logger('Chat');

  constructor(
    @InjectModel(CONVERSATION_MODEL) private readonly conversations: Model<Conversation>,
    @InjectModel(CHAT_MESSAGE_MODEL) private readonly messages: Model<ChatMessage>,
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(CUSTOMER_MODEL) private readonly customers: Model<Customer>,
    @InjectModel(ORDER_MODEL) private readonly orders: Model<Order>,
    @InjectModel(MEMBERSHIP_MODEL) private readonly memberships: Model<Membership>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    private readonly accounts: AccountsService,
    private readonly mailer: Mailer,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ---------- Núcleo ----------

  /** Grava a mensagem e atualiza a conversa (reabre se estava encerrada). */
  private async append(conv: Conversation, from: ChatAuthor, author: Author, body: string, now: Date) {
    const storeId = conv.storeId;
    const message = await this.messages.create({
      storeId,
      conversationId: conv._id,
      from,
      authorId: author.id,
      authorName: author.name,
      text: body,
      createdAt: now,
    });
    const unreadField = from === 'store' ? 'otherUnread' : 'storeUnread';
    const updated = (await this.conversations
      .findOneAndUpdate(
        { storeId, _id: conv._id },
        {
          $set: { lastMessageAt: now, lastMessageFrom: from, lastMessagePreview: preview(body), status: 'open', closedAt: null },
          $inc: { messagesCount: 1, [unreadField]: 1 },
        },
        { returnDocument: 'after' },
      )
      .lean()) as Conversation;
    return { message: message.toObject() as ChatMessage, conversation: updated, firstUnread: updated[unreadField] === 1 };
  }

  private async create(storeId: string, channel: ChatChannel, from: ChatAuthor, author: Author, dto: StartDto, extra: Record<string, unknown>, now: Date) {
    const doc: Record<string, unknown> = {
        storeId,
        channel,
        topic: dto.topic,
        subject: dto.subject,
        orderNumber: dto.orderNumber ?? null,
        ...extra,
        status: 'open',
        lastMessageAt: now,
        lastMessageFrom: from,
        lastMessagePreview: '',
        messagesCount: 0,
        storeUnread: 0,
        otherUnread: 0,
    };
    const conv = (await this.conversations.create(doc)).toObject() as unknown as Conversation;
    return this.append(conv, from, author, dto.text, now);
  }

  private async thread(conv: Conversation, viewer: Viewer, store: Pick<Store, '_id' | 'name' | 'slug'>) {
    const unreadField = viewer === 'store' ? 'storeUnread' : 'otherUnread';
    if (conv[unreadField] > 0) {
      await this.conversations.updateOne({ storeId: conv.storeId, _id: conv._id }, { $set: { [unreadField]: 0 } });
      conv = { ...conv, [unreadField]: 0 };
    }
    const items = await this.messages
      .find({ storeId: conv.storeId, conversationId: conv._id })
      .sort({ createdAt: -1 })
      .limit(THREAD_LIMIT)
      .lean();
    return {
      conversation: conversationView(conv, viewer, store),
      messages: items.reverse().map((m) => messageView(m as ChatMessage, viewer, store.name)),
    };
  }

  private async listPage(filter: Record<string, unknown>, q: { status: string; busca: string; page: number; limit: number }, viewer: Viewer, storesById: Map<string, Store>) {
    const f: Record<string, unknown> = { ...filter };
    if (q.status !== 'all') f.status = q.status;
    if (q.busca) {
      const rx = new RegExp(escapeRegex(q.busca), 'i');
      f.$or = [{ subject: rx }, { customerName: rx }, { customerEmail: rx }, { lastMessagePreview: rx }, { 'openedBy.name': rx }];
    }
    const [items, total] = await Promise.all([
      this.conversations
        .find(f)
        .sort({ lastMessageAt: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .lean(),
      this.conversations.countDocuments(f),
    ]);
    return {
      items: items.map((c) => conversationView(c as Conversation, viewer, storesById.get(String(c.storeId)) ?? null)),
      total,
      page: q.page,
      limit: q.limit,
    } satisfies Page<ConversationView>;
  }

  // ---------- Cliente (site da loja) ----------

  async customerList(slug: string, token: string | undefined) {
    const { store, storeId, customer } = await this.accounts.session(slug, token);
    const items = await this.conversations.find({ storeId, channel: 'customer', customerId: customer._id }).sort({ lastMessageAt: -1 }).limit(100).lean();
    return { items: items.map((c) => conversationView(c as Conversation, 'customer', store)) };
  }

  async customerStart(slug: string, token: string | undefined, dto: StartDto, now = new Date()) {
    const { store, storeId, customer } = await this.accounts.session(slug, token);
    const started = await this.conversations.countDocuments({
      storeId,
      channel: 'customer',
      customerId: customer._id,
      createdAt: { $gt: new Date(now.getTime() - 86_400_000) },
    });
    if (started >= CUSTOMER_STARTS_PER_DAY) throw tooMany('Você já abriu várias conversas hoje. Continue numa delas ou tente amanhã.');
    await this.customerRate(storeId, customer, now);
    if (dto.orderNumber) {
      const mine = await this.orders.exists({ storeId, number: dto.orderNumber, customerId: customer._id });
      if (!mine) throw unprocessable('Não achamos esse pedido na sua conta.', { orderNumber: 'Confira o número do pedido.' });
    }
    const { conversation, message } = await this.create(
      storeId,
      'customer',
      'customer',
      { id: customer._id, name: customer.name },
      dto,
      { customerId: customer._id, customerName: customer.name, customerEmail: customer.email },
      now,
    );
    this.notify(store, conversation, message, true);
    return this.thread(conversation, 'customer', store);
  }

  private async customerConversation(slug: string, token: string | undefined, id: string) {
    const { store, storeId, customer } = await this.accounts.session(slug, token);
    const conv = (await this.conversations.findOne({ storeId, _id: id, channel: 'customer', customerId: customer._id }).lean()) as Conversation | null;
    if (!conv) throw notFound('Conversa não encontrada.');
    return { store, storeId, customer, conv };
  }

  async customerThread(slug: string, token: string | undefined, id: string) {
    const { store, conv } = await this.customerConversation(slug, token, id);
    return this.thread(conv, 'customer', store);
  }

  async customerReply(slug: string, token: string | undefined, id: string, body: string, now = new Date()) {
    const { store, storeId, customer, conv } = await this.customerConversation(slug, token, id);
    await this.customerRate(storeId, customer, now);
    const { conversation, message, firstUnread } = await this.append(conv, 'customer', { id: customer._id, name: customer.name }, body, now);
    if (firstUnread) this.notify(store, conversation, message, false);
    return this.thread(conversation, 'customer', store);
  }

  private async customerRate(storeId: string, customer: Customer, now: Date) {
    const sent = await this.messages.countDocuments({ storeId, from: 'customer', authorId: customer._id, createdAt: { $gt: new Date(now.getTime() - 3_600_000) } });
    if (sent >= CUSTOMER_MESSAGES_PER_HOUR) throw tooMany('Muitas mensagens em pouco tempo. Aguarde a resposta da loja.');
  }

  // ---------- Loja (painel) ----------

  private async storeOf(user: AuthUser) {
    const store = (await this.stores.findById(user.storeId).lean()) as Store | null;
    if (!store) throw notFound('Loja não encontrada.');
    return store;
  }

  async storeList(user: AuthUser, q: z.infer<typeof inboxQuery>) {
    const store = await this.storeOf(user);
    const channel: ChatChannel = q.caixa === 'opta' ? 'support' : 'customer';
    const [list, unread] = await Promise.all([
      this.listPage({ storeId: user.storeId, channel }, q, 'store', new Map([[user.storeId, store]])),
      this.storeUnread(user),
    ]);
    return { ...list, unread };
  }

  /** Conversas com mensagem que a loja não viu, por caixa. */
  async storeUnread(user: AuthUser) {
    const [customers, support] = await Promise.all([
      this.conversations.countDocuments({ storeId: user.storeId, channel: 'customer', storeUnread: { $gt: 0 } }),
      this.conversations.countDocuments({ storeId: user.storeId, channel: 'support', storeUnread: { $gt: 0 } }),
    ]);
    return { customers, support, total: customers + support };
  }

  async storeStart(user: AuthUser, dto: StartDto, now = new Date()) {
    const store = await this.storeOf(user);
    const started = await this.conversations.countDocuments({
      storeId: user.storeId,
      channel: 'support',
      createdAt: { $gt: new Date(now.getTime() - 86_400_000) },
    });
    if (started >= STORE_STARTS_PER_DAY) throw tooMany('A loja já abriu várias conversas com a Opta hoje. Continue numa delas.');
    const { conversation, message } = await this.create(
      user.storeId,
      'support',
      'store',
      { id: oid(user.id), name: user.name },
      { ...dto, orderNumber: null },
      { openedBy: { userId: oid(user.id), name: user.name, email: user.email } },
      now,
    );
    this.notify(store, conversation, message, true);
    return this.thread(conversation, 'store', store);
  }

  private async storeConversation(user: AuthUser, id: string) {
    const [store, conv] = await Promise.all([this.storeOf(user), this.conversations.findOne({ storeId: user.storeId, _id: id }).lean()]);
    if (!conv) throw notFound('Conversa não encontrada.');
    return { store, conv: conv as Conversation };
  }

  async storeThread(user: AuthUser, id: string) {
    const { store, conv } = await this.storeConversation(user, id);
    return this.thread(conv, 'store', store);
  }

  async storeReply(user: AuthUser, id: string, body: string, now = new Date()) {
    const { store, conv } = await this.storeConversation(user, id);
    const { conversation, message, firstUnread } = await this.append(conv, 'store', { id: oid(user.id), name: user.name }, body, now);
    if (firstUnread) this.notify(store, conversation, message, false);
    return this.thread(conversation, 'store', store);
  }

  async storeSetStatus(user: AuthUser, id: string, status: 'open' | 'closed', now = new Date()) {
    const { store, conv } = await this.storeConversation(user, id);
    const updated = await this.setStatus(conv, status, now);
    return this.thread(updated, 'store', store);
  }

  private async setStatus(conv: Conversation, status: 'open' | 'closed', now: Date) {
    return (await this.conversations
      .findOneAndUpdate({ storeId: conv.storeId, _id: conv._id }, { $set: { status, closedAt: status === 'closed' ? now : null } }, { returnDocument: 'after' })
      .lean()) as Conversation;
  }

  // ---------- Opta (administração da plataforma) ----------

  async adminList(q: z.infer<typeof adminInboxQuery>) {
    const stores = (await this.stores.find(q.loja ? { _id: q.loja } : {}).select('name slug').lean()) as Store[];
    const byId = new Map(stores.map((s) => [String(s._id), s]));
    const ids = stores.map((s) => s._id);
    const [list, unread] = await Promise.all([this.listPage({ storeId: { $in: ids }, channel: 'support' }, q, 'opta', byId), this.adminUnread()]);
    return { ...list, unread };
  }

  /** Conversas das lojas com mensagem que a Opta não viu. */
  async adminUnread() {
    const ids = (await this.stores.find({}).select('_id').lean()).map((s) => s._id);
    const support = await this.conversations.countDocuments({ storeId: { $in: ids }, channel: 'support', otherUnread: { $gt: 0 } });
    return { support, total: support };
  }

  private async adminConversation(id: string) {
    // A Opta abre conversas de qualquer loja pelo id: exceção explícita à trava por loja.
    const conv = (await this.conversations.findOne({ _id: id, channel: 'support' }).setOptions({ crossTenant: true }).lean()) as Conversation | null;
    if (!conv) throw notFound('Conversa não encontrada.');
    const store = (await this.stores.findById(conv.storeId).lean()) as Store | null;
    if (!store) throw notFound('Loja não encontrada.');
    return { store, conv };
  }

  async adminThread(id: string) {
    const { store, conv } = await this.adminConversation(id);
    return this.thread(conv, 'opta', store);
  }

  async adminReply(user: AuthUser, id: string, body: string, now = new Date()) {
    const { store, conv } = await this.adminConversation(id);
    const { conversation, message, firstUnread } = await this.append(conv, 'opta', { id: oid(user.id), name: user.name }, body, now);
    if (firstUnread) this.notify(store, conversation, message, false);
    return this.thread(conversation, 'opta', store);
  }

  async adminSetStatus(id: string, status: 'open' | 'closed', now = new Date()) {
    const { store, conv } = await this.adminConversation(id);
    return this.thread(await this.setStatus(conv, status, now), 'opta', store);
  }

  // ---------- Avisos por e-mail ----------

  private dashboardUrl() {
    const set = this.config.get('DASHBOARD_URL', { infer: true });
    if (set) return set.replace(/\/$/, '');
    return this.config.get('NODE_ENV', { infer: true }) === 'production'
      ? this.config.get('PUBLIC_URL', { infer: true }).replace(/\/$/, '')
      : 'http://localhost:5173';
  }

  private storefrontUrl(slug: string, path: string) {
    return this.config.get('NODE_ENV', { infer: true }) === 'production'
      ? `https://${storeHost(slug)}${path}`
      : `http://localhost:3000${path}?loja=${encodeURIComponent(slug)}`;
  }

  /** Quem recebe pela loja: o e-mail de contato dela ou, sem ele, os donos. */
  private async storeRecipients(store: Store) {
    if (store.email) return [store.email];
    const owners = await this.memberships.find({ storeId: store._id, role: 'owner' }).select('userId').lean();
    const users = await this.users.find({ _id: { $in: owners.map((m) => m.userId) } }).select('email').lean();
    return users.map((u) => u.email);
  }

  /** Quem recebe pela Opta: SUPPORT_EMAIL ou, sem ele, os administradores da plataforma. */
  private async optaRecipients() {
    const set = this.config
      .get('SUPPORT_EMAIL', { infer: true })
      .split(',')
      .map((e) => e.trim())
      .filter(Boolean);
    if (set.length) return set;
    const admins = await this.users.find({ platformRole: 'admin' }).select('email').lean();
    return admins.map((u) => u.email);
  }

  /** Envia em segundo plano: uma falha no e-mail não desfaz a mensagem, só fica no log. */
  private notify(store: Store, conv: Conversation, message: ChatMessage, isNew: boolean) {
    this.deliver(store, conv, message, isNew).catch((err: Error) => {
      this.log.warn(`Aviso por e-mail da conversa ${String(conv._id)} falhou: ${err.message}`);
    });
  }

  /** Último envio (para os testes esperarem o e-mail sair). */
  lastDelivery: Promise<void> = Promise.resolve();

  private deliver(store: Store, conv: Conversation, message: ChatMessage, isNew: boolean) {
    const run = async () => {
      const id = String(conv._id);
      const base = {
        storeName: store.name,
        subject: conv.subject,
        topic: TOPIC_LABEL[conv.topic],
        orderNumber: conv.orderNumber,
        sentAt: message.createdAt,
        text: message.text,
      };
      let to: string[];
      let fromName = 'Opta Commerce';
      let mail: Parameters<typeof renderChatEmail>[0];
      let subjectLine: string;

      if (message.from === 'customer') {
        to = await this.storeRecipients(store);
        subjectLine = isNew ? `Nova mensagem de ${conv.customerName}: ${conv.subject}` : `${conv.customerName} respondeu: ${conv.subject}`;
        mail = {
          ...base,
          heading: isNew ? `Nova mensagem de ${conv.customerName}` : `${conv.customerName} respondeu`,
          intro: isNew ? 'Um cliente da loja começou uma conversa pelo site.' : 'O cliente mandou uma nova mensagem na conversa.',
          sender: { name: conv.customerName, email: conv.customerEmail },
          link: { href: `${this.dashboardUrl()}/mensagens/${id}`, label: 'Responder no painel' },
          footer: `Você recebeu este aviso porque é o contato da ${store.name} na Opta Commerce.`,
        };
      } else if (message.from === 'store' && conv.channel === 'customer') {
        // Conta excluída: sem e-mail para avisar.
        const customer = await this.customers.findOne({ storeId: conv.storeId, _id: conv.customerId, accountCreatedAt: { $exists: true } }).select('email name').lean();
        if (!customer) return;
        to = [customer.email];
        fromName = store.name;
        subjectLine = `${store.name} respondeu: ${conv.subject}`;
        mail = {
          ...base,
          heading: `${store.name} respondeu sua mensagem`,
          intro: `Olá, ${customer.name.split(/\s+/)[0]}. A loja respondeu a conversa que você começou no site.`,
          sender: { name: store.name },
          link: { href: this.storefrontUrl(store.slug, `/mensagens/${id}`), label: 'Ver e responder no site' },
          footer: `Você recebeu este e-mail porque mandou uma mensagem para a ${store.name}. Para responder, use o botão acima: este endereço não recebe respostas.`,
        };
      } else if (message.from === 'store') {
        to = await this.optaRecipients();
        subjectLine = isNew ? `[${store.name}] ${conv.subject}` : `[${store.name}] respondeu: ${conv.subject}`;
        mail = {
          ...base,
          heading: isNew ? `${store.name} abriu uma conversa` : `${store.name} respondeu`,
          intro: isNew ? 'Uma loja parceira mandou uma mensagem para a Opta pelo painel.' : 'A loja mandou uma nova mensagem na conversa com a Opta.',
          sender: { name: `${message.authorName} (${store.name})`, email: conv.openedBy?.email ?? undefined },
          link: { href: `${this.dashboardUrl()}/admin/mensagens/${id}`, label: 'Responder no painel da Opta' },
          footer: 'Você recebeu este aviso porque atende as lojas parceiras da Opta Commerce.',
        };
      } else {
        to = await this.storeRecipients(store);
        subjectLine = `A Opta respondeu: ${conv.subject}`;
        mail = {
          ...base,
          heading: 'A Opta respondeu sua mensagem',
          intro: 'A equipe da Opta respondeu a conversa que a loja abriu pelo painel.',
          sender: { name: `${message.authorName} (Opta)` },
          link: { href: `${this.dashboardUrl()}/mensagens/${id}`, label: 'Ver no painel' },
          footer: `Você recebeu este aviso porque é o contato da ${store.name} na Opta Commerce.`,
        };
      }

      const { html, text: plain } = renderChatEmail(mail);
      await this.mailer.send({ to, subject: subjectLine, html, text: plain, fromName });
    };
    const p = run();
    this.lastDelivery = p.catch(() => undefined);
    return p;
  }
}

// ---------- Rotas ----------

/** Painel da loja: conversas com os clientes e com a Opta. */
@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  list(@CurrentUser() user: AuthUser, @Query({ schema: inboxQuery }) q: z.infer<typeof inboxQuery>) {
    return this.chat.storeList(user, q);
  }

  @Get('unread')
  @Can(StorePolicy, 'operate')
  unread(@CurrentUser() user: AuthUser) {
    return this.chat.storeUnread(user);
  }

  /** Nova conversa com a Opta. */
  @Post()
  @Can(StorePolicy, 'operate')
  start(@CurrentUser() user: AuthUser, @Body({ schema: startSchema }) dto: StartDto) {
    return this.chat.storeStart(user, dto);
  }

  @Get(':id')
  @Can(StorePolicy, 'operate')
  thread(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    return this.chat.storeThread(user, id);
  }

  @Post(':id/messages')
  @Can(StorePolicy, 'operate')
  reply(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string, @Body({ schema: replySchema }) dto: z.infer<typeof replySchema>) {
    return this.chat.storeReply(user, id, dto.text);
  }

  @Post(':id/close')
  @HttpCode(200)
  @Can(StorePolicy, 'operate')
  close(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    return this.chat.storeSetStatus(user, id, 'closed');
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @Can(StorePolicy, 'operate')
  reopen(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    return this.chat.storeSetStatus(user, id, 'open');
  }
}

/** Painel da Opta: conversas abertas pelas lojas. */
@Controller('admin/chat')
export class AdminChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  @Can(PlatformPolicy, 'admin')
  list(@Query({ schema: adminInboxQuery }) q: z.infer<typeof adminInboxQuery>) {
    return this.chat.adminList(q);
  }

  @Get('unread')
  @Can(PlatformPolicy, 'admin')
  unread() {
    return this.chat.adminUnread();
  }

  @Get(':id')
  @Can(PlatformPolicy, 'admin')
  thread(@Param('id', { schema: objectId }) id: string) {
    return this.chat.adminThread(id);
  }

  @Post(':id/messages')
  @Can(PlatformPolicy, 'admin')
  reply(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string, @Body({ schema: replySchema }) dto: z.infer<typeof replySchema>) {
    return this.chat.adminReply(user, id, dto.text);
  }

  @Post(':id/close')
  @HttpCode(200)
  @Can(PlatformPolicy, 'admin')
  close(@Param('id', { schema: objectId }) id: string) {
    return this.chat.adminSetStatus(id, 'closed');
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @Can(PlatformPolicy, 'admin')
  reopen(@Param('id', { schema: objectId }) id: string) {
    return this.chat.adminSetStatus(id, 'open');
  }
}

/** Site da loja: conversas do cliente logado (a sessão vem no cabeçalho, repassada pela loja). */
@Public()
@Controller('public/storefront/:slug/account/conversations')
export class StorefrontChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  list(@Param('slug', { schema: slugParam }) slug: string, @Headers(SESSION_HEADER) token?: string) {
    return this.chat.customerList(slug, token);
  }

  @Post()
  start(@Param('slug', { schema: slugParam }) slug: string, @Headers(SESSION_HEADER) token: string | undefined, @Body({ schema: startSchema }) dto: StartDto) {
    return this.chat.customerStart(slug, token, dto);
  }

  @Get(':id')
  thread(@Param('slug', { schema: slugParam }) slug: string, @Param('id', { schema: objectId }) id: string, @Headers(SESSION_HEADER) token?: string) {
    return this.chat.customerThread(slug, token, id);
  }

  @Post(':id/messages')
  reply(
    @Param('slug', { schema: slugParam }) slug: string,
    @Param('id', { schema: objectId }) id: string,
    @Headers(SESSION_HEADER) token: string | undefined,
    @Body({ schema: replySchema }) dto: z.infer<typeof replySchema>,
  ) {
    return this.chat.customerReply(slug, token, id, dto.text);
  }
}
