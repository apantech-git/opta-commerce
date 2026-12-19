import { randomBytes } from 'node:crypto';
import { platformFee } from '@opta/shared';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Injectable,
  Ip,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, Types } from 'mongoose';
import { z } from 'zod';
import { AccountsService, SESSION_HEADER, TERMS_VERSION } from '../accounts/accounts.js';
import { PRODUCT_MODEL, type Product, VARIANT_MODEL, type Variant } from '../catalog/catalog.schemas.js';
import { CheckoutService } from '../checkout/checkout.js';
import type { AuthUser } from '../common/auth-user.js';
import { isValidCpf } from '../common/br.js';
import { conflict, notFound, unprocessable } from '../common/errors.js';
import { escapeRegex, objectId, oid, type Page, pageQuery } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import type { Env } from '../config/env.js';
import { brDateTime } from '../mail/chat-email.js';
import { Mailer } from '../mail/mailer.js';
import { renderNoticeEmail } from '../mail/notice-email.js';
import { ORDER_MODEL, type Order } from '../orders/orders.schemas.js';
import { addressInput, OrdersService, variantLabel } from '../orders/orders.service.js';
import { GatewayError, PaymentGateway } from '../payments/payment-gateway.js';
import { PaymentsService } from '../payments/payments.js';
import { MEMBERSHIP_MODEL, type Membership } from '../stores/membership.schema.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { USER_MODEL, type User } from '../users/user.schema.js';
import { type CanceledBy, SUBSCRIPTION_MODEL, SUBSCRIPTION_STATUS, type Subscription } from './subscription.schema.js';

/** Intervalo mínimo entre consultas da mesma assinatura (página, aviso e varredura). */
const SYNC_EVERY_MS = 8_000;
/** De quanto em quanto tempo a API confere as assinaturas no gateway. */
const SWEEP_EVERY_MS = 10 * 60_000;
/** Assinatura sem cobrança nova é conferida ao menos a cada 6 h (pega avisos perdidos). */
const STALE_MS = 6 * 60 * 60_000;

const onlyDigits = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''));

/** Luhn: pega número de cartão digitado errado antes de ir ao gateway. */
const luhn = (n: string) => {
  let sum = 0;
  for (let i = 0; i < n.length; i++) {
    let d = Number(n[n.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
};

/**
 * Cartão: passa por aqui direto para o gateway. Nunca é gravado nem vai para o
 * log; as mensagens de erro não repetem o que foi digitado.
 */
const cardInput = z.object({
  holderName: z.string().trim().min(2, 'Nome como está no cartão.').max(100),
  number: onlyDigits.pipe(z.string().regex(/^\d{13,19}$/, 'Número do cartão inválido.').refine(luhn, 'Número do cartão inválido.')),
  expiry: z
    .string()
    .trim()
    .regex(/^(0[1-9]|1[0-2])\s*\/\s*(\d{2}|\d{4})$/, 'Validade no formato MM/AA.'),
  ccv: onlyDigits.pipe(z.string().regex(/^\d{3,4}$/, 'Código de segurança com 3 ou 4 números.')),
});

export const subscribeSchema = z.object({
  variantId: objectId,
  customer: z.object({
    name: z
      .string()
      .trim()
      .max(120)
      .refine((v) => v.split(/\s+/).filter(Boolean).length >= 2, 'Informe nome e sobrenome.'),
    phone: onlyDigits.pipe(z.string().regex(/^\d{10,11}$/, 'Celular com DDD.')),
    document: onlyDigits.pipe(z.string().refine(isValidCpf, 'CPF inválido.')),
  }),
  address: addressInput,
  shippingServiceId: z.string().regex(/^\d{1,10}$/, 'Escolha a forma de entrega.'),
  card: cardInput,
  /** Aceite explícito da cobrança mensal automática e das regras de cancelamento. */
  acceptRecurring: z.literal(true, 'Para assinar, aceite a cobrança mensal automática.'),
});
export type SubscribeDto = z.infer<typeof subscribeSchema>;

export const subscriptionQuoteSchema = z.object({
  variantId: objectId,
  zip: onlyDigits.pipe(z.string().length(8, 'CEP com 8 dígitos.')),
});

export const listSubscriptionsQuery = pageQuery.extend({
  status: z.enum(SUBSCRIPTION_STATUS).optional(),
  search: z.string().trim().max(100).optional(),
});
export type ListSubscriptionsQuery = z.infer<typeof listSubscriptionsQuery>;

const cancelSchema = z.object({ reason: z.string().trim().max(300).default('') });

const slugParam = z.string().trim().toLowerCase().max(120);

/** IP no formato que o gateway aceita: IPv4 mapeado em IPv6 vira IPv4; o loopback local, 127.0.0.1. */
export const plainIp = (ip: string | undefined) => {
  const v = (ip ?? '').trim().replace(/^::ffff:/i, '');
  return !v || v === '::1' ? '127.0.0.1' : v;
};

/** AAAA-MM-DD de hoje no horário de Brasília (a primeira cobrança sai na hora). */
const todayInBrazil = (now: Date) => now.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/**
 * Assinatura mensal de produto: a cliente assina pelo site (cartão, frete
 * fixado na adesão), o gateway cobra todo mês na conta do lojista e cada mês
 * pago vira um pedido pago, que a loja envia pelo quadro de pedidos.
 *
 * Cancelamento a qualquer momento, pelo site ou pelo painel: o gateway para de
 * cobrar na hora e apaga o que estiver pendente; um mês já pago continua
 * valendo (o pedido dele segue para envio).
 */
@Injectable()
export class SubscriptionsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Assinaturas');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectModel(SUBSCRIPTION_MODEL) private readonly subs: Model<Subscription>,
    @InjectModel(PRODUCT_MODEL) private readonly products: Model<Product>,
    @InjectModel(VARIANT_MODEL) private readonly variants: Model<Variant>,
    @InjectModel(ORDER_MODEL) private readonly orderModel: Model<Order>,
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(MEMBERSHIP_MODEL) private readonly memberships: Model<Membership>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    private readonly checkout: CheckoutService,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly gateway: PaymentGateway,
    private readonly accounts: AccountsService,
    private readonly uploads: UploadsService,
    private readonly mailer: Mailer,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onModuleInit() {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.timer = setInterval(() => void this.sweep().catch((err) => this.log.error(`Varredura: ${(err as Error).message}`)), SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- Site da loja ----------

  /** Frete do produto de assinatura até o CEP (o valor entra fixo na mensalidade). */
  async quote(slug: string, dto: z.infer<typeof subscriptionQuoteSchema>) {
    const store = await this.checkout.storeBySlug(slug);
    this.checkout.assertReady(store);
    await this.subscribable(store._id, dto.variantId);
    const options = await this.checkout.shippingFor(store, dto.zip, [{ variantId: dto.variantId, quantity: 1 }], undefined, 'subscription');
    if (!options.length) throw unprocessable('Nenhuma transportadora entrega neste CEP.', { zip: 'Sem entrega para este CEP.' });
    return { options };
  }

  /**
   * Adesão: confere produto e frete (nunca vindos do navegador), cria a
   * assinatura no gateway com a primeira cobrança para hoje e, se o cartão
   * passar, já gera o pedido do primeiro mês.
   */
  async subscribe(slug: string, dto: SubscribeDto, session: string | undefined, ip: string, now = new Date()) {
    const store = await this.checkout.storeBySlug(slug);
    this.checkout.assertReady(store);
    const storeId = String(store._id);
    const account = await this.accounts.requireCustomer(storeId, session);
    const apiKey = this.payments.apiKeyOf(store);
    const { product, variant } = await this.subscribable(store._id, dto.variantId);
    if (variant.stock - variant.reserved < 1) {
      throw conflict('INSUFFICIENT_STOCK', `${product.name} está sem estoque agora. Tente de novo mais tarde.`, { variantId: dto.variantId });
    }

    const already = await this.subs.exists({
      storeId,
      customerId: account._id,
      productId: product._id,
      status: { $in: ['pending', 'active', 'past_due'] },
    });
    if (already) throw conflict('ALREADY_SUBSCRIBED', 'Você já assina este produto. Veja em Minha conta.');

    const options = await this.checkout.shippingFor(store, dto.address.zip, [{ variantId: dto.variantId, quantity: 1 }], dto.shippingServiceId, 'subscription');
    const option = options.find((o) => o.id === dto.shippingServiceId);
    if (!option) {
      throw unprocessable('Essa forma de entrega não está mais disponível para o seu CEP. Escolha outra.', {
        shippingServiceId: 'Escolha outra forma de entrega.',
      });
    }

    const customer = { name: dto.customer.name, email: account.email, phone: dto.customer.phone, document: dto.customer.document };
    const totalCents = variant.priceCents + option.priceCents;
    const label = variantLabel(variant);
    const [created] = await this.subs.create([
      {
        storeId: store._id,
        customerId: account._id,
        customer,
        productId: product._id,
        variantId: variant._id,
        item: { name: product.name, variantLabel: label, imageKey: product.images?.[0]?.key ?? null },
        priceCents: variant.priceCents,
        shippingCents: option.priceCents,
        totalCents,
        shipping: {
          address: { ...dto.address, recipient: dto.address.recipient || customer.name },
          carrier: option.carrier,
          service: option.service,
          deadlineDays: option.deadlineDays,
          serviceId: option.id,
        },
        status: 'pending',
        gateway: { provider: store.payments!.provider },
        termsVersion: TERMS_VERSION,
      },
    ]);
    const id = String(created!._id);

    const [month, year] = dto.card.expiry.split('/').map((p) => p.trim()) as [string, string];
    const wallet = this.config.get('ASAAS_PLATFORM_WALLET_ID', { infer: true });
    let made;
    try {
      made = await this.gateway.createSubscription(apiKey, {
        customer,
        holder: {
          name: customer.name,
          email: customer.email,
          document: customer.document,
          zip: dto.address.zip,
          addressNumber: dto.address.number,
          phone: customer.phone,
        },
        card: { holderName: dto.card.holderName, number: dto.card.number, expiryMonth: month, expiryYear: year.length === 2 ? `20${year}` : year, ccv: dto.card.ccv },
        valueCents: totalCents,
        nextDueDate: todayInBrazil(now),
        description: `Assinatura mensal: ${product.name}${label ? ` (${label})` : ''} - ${store.name}`,
        reference: `${storeId}:sub:${id}`,
        split: wallet ? { walletId: wallet, cents: platformFee(totalCents) } : undefined,
        remoteIp: plainIp(ip),
      });
    } catch (err) {
      // Só a mensagem do gateway vai para o log (nunca o cartão).
      this.log.warn(`Loja ${storeId}, assinatura ${id}: recusada no gateway (${(err as Error).message}).`);
      await this.subs.deleteOne({ storeId, _id: id });
      throw this.payments.toHttp(err);
    }

    await this.subs.updateOne(
      { storeId, _id: id },
      { $set: { status: 'active', 'gateway.subscriptionId': made.id, card: made.card, startedAt: now, nextChargeDate: todayInBrazil(now) } },
    );
    await this.sync(storeId, id, { force: true, now }).catch((err) => this.log.warn(`Assinatura ${id}: ${(err as Error).message}`));
    return this.customerView(await this.load(storeId, id));
  }

  /** Assinaturas da cliente logada (Minha conta). */
  async mine(slug: string, session: string | undefined) {
    const { storeId, customer } = await this.accounts.session(slug, session);
    const list = await this.subs
      .find({ storeId, customerId: customer._id, status: { $ne: 'pending' } })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return { items: list.map((s) => this.customerView(s as Subscription)) };
  }

  /** A cliente cancela pelo site: vale na hora. A loja recebe aviso no painel e por e-mail. */
  async cancelMine(slug: string, session: string | undefined, id: string, now = new Date()) {
    const { storeId, customer } = await this.accounts.session(slug, session);
    const sub = await this.subs.findOne({ storeId, _id: id, customerId: customer._id }).lean();
    if (!sub || sub.status === 'pending') throw notFound('Assinatura não encontrada.');
    const done = await this.cancel(storeId, sub as Subscription, 'customer', '', now);
    return this.customerView(done);
  }

  // ---------- Painel ----------

  async list(storeId: string, q: ListSubscriptionsQuery): Promise<Page<ReturnType<SubscriptionsService['row']>>> {
    const filter: Record<string, unknown> = { storeId, status: q.status ?? { $ne: 'pending' } };
    if (q.search) {
      const rx = new RegExp(escapeRegex(q.search), 'i');
      filter.$or = [{ 'customer.name': rx }, { 'customer.email': rx }, { 'item.name': rx }];
    }
    const [items, total] = await Promise.all([
      this.subs
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .lean(),
      this.subs.countDocuments(filter),
    ]);
    return { items: items.map((s) => this.row(s as Subscription)), total, page: q.page, limit: q.limit };
  }

  /** Números do topo da página de assinaturas. */
  async summary(storeId: string) {
    const rows = await this.subs.aggregate<{ _id: string; n: number; cents: number }>([
      { $match: { storeId: oid(storeId), status: { $ne: 'pending' } } },
      { $group: { _id: '$status', n: { $sum: 1 }, cents: { $sum: '$totalCents' } } },
    ]);
    const by = Object.fromEntries(rows.map((r) => [r._id, r]));
    return {
      active: by.active?.n ?? 0,
      pastDue: by.past_due?.n ?? 0,
      canceled: by.canceled?.n ?? 0,
      /** Quanto entra por mês com as assinaturas ativas e em atraso (bruto). */
      monthlyCents: (by.active?.cents ?? 0) + (by.past_due?.cents ?? 0),
    };
  }

  async detail(storeId: string, id: string) {
    let sub = await this.load(storeId, id);
    if (sub.status !== 'canceled' && sub.status !== 'pending') {
      await this.sync(storeId, id).catch((err) => this.log.warn(`Assinatura ${id}: ${(err as Error).message}`));
      sub = await this.load(storeId, id);
    }
    const orderIds = sub.cycles.map((c) => c.orderId).filter((v): v is NonNullable<typeof v> => !!v);
    const orders = await this.orderModel.find({ storeId, _id: { $in: orderIds } }).select('number status placedAt totalCents shipping.trackingCode').lean();
    const orderOf = new Map(orders.map((o) => [String(o._id), o]));
    return {
      ...this.row(sub),
      customer: { id: String(sub.customerId), ...sub.customer },
      shipping: sub.shipping,
      priceCents: sub.priceCents,
      shippingCents: sub.shippingCents,
      card: sub.card,
      termsVersion: sub.termsVersion,
      cancelReason: sub.cancelReason,
      cycles: [...sub.cycles]
        .sort((a, b) => b.cycle - a.cycle)
        .map((c) => {
          const o = c.orderId ? orderOf.get(String(c.orderId)) : undefined;
          return {
            cycle: c.cycle,
            dueDate: c.dueDate,
            paidAt: c.paidAt,
            order: o ? { id: String(o._id), number: o.number, status: o.status, trackingCode: o.shipping?.trackingCode || null } : null,
          };
        }),
    };
  }

  async cancelByStore(storeId: string, id: string, reason: string, now = new Date()) {
    const sub = await this.load(storeId, id);
    if (sub.status === 'pending') throw notFound('Assinatura não encontrada.');
    return this.detail(storeId, String((await this.cancel(storeId, sub, 'store', reason, now))._id));
  }

  // ---------- Gateway ----------

  /** Aviso do gateway (cobrança ou assinatura): confere tudo na fonte. */
  async onGatewayEvent(reference: string | null | undefined, gatewaySubscriptionId: string | null | undefined) {
    let storeId: string | undefined;
    let id: string | undefined;
    const ref = reference?.split(':');
    if (ref?.length === 3 && ref[1] === 'sub' && /^[a-f\d]{24}$/i.test(ref[0]!) && /^[a-f\d]{24}$/i.test(ref[2]!)) {
      [storeId, , id] = ref;
    } else if (gatewaySubscriptionId) {
      // Sem a nossa referência: procura pelo código do gateway (exceção consciente ao filtro por loja).
      const found = await this.subs.findOne({ 'gateway.subscriptionId': gatewaySubscriptionId }).setOptions({ crossTenant: true }).select('storeId').lean();
      if (found) [storeId, id] = [String(found.storeId), String(found._id)];
    }
    if (!storeId || !id) return false;
    const sub = await this.subs.findOne({ storeId, _id: id }).select('gateway.subscriptionId').lean();
    if (!sub || (gatewaySubscriptionId && sub.gateway?.subscriptionId !== gatewaySubscriptionId)) return false;
    await this.sync(storeId, id, { force: true });
    return true;
  }

  /**
   * Leva a assinatura ao estado do gateway: cada cobrança paga vira um pedido
   * pago (uma vez só), cobrança recusada deixa "em atraso" e assinatura
   * encerrada lá fica cancelada aqui.
   */
  async sync(storeId: string, id: string, opts: { force?: boolean; now?: Date } = {}) {
    const now = opts.now ?? new Date();
    const claim = await this.subs.updateOne(
      {
        storeId,
        _id: id,
        'gateway.subscriptionId': { $type: 'string' },
        ...(!opts.force && {
          $or: [{ checkedAt: { $exists: false } }, { checkedAt: { $lt: new Date(now.getTime() - SYNC_EVERY_MS) } }],
        }),
      },
      { $set: { checkedAt: now } },
    );
    if (claim.matchedCount !== 1) return;
    const sub = await this.load(storeId, id);
    const store = await this.stores.findById(storeId).lean();
    if (!store || !sub.gateway?.subscriptionId) return;
    const apiKey = this.payments.apiKeyOf(store as Store);
    const gid = sub.gateway.subscriptionId;

    const [charges, info] = await Promise.all([this.gateway.subscriptionCharges(apiKey, gid), this.gateway.subscriptionInfo(apiKey, gid)]);
    for (const charge of charges) {
      // O gateway informa só o dia do pagamento: o horário nunca passa de agora.
      if (charge.status === 'paid') await this.ship(store as Store, sub, charge.id, charge.dueDate, charge.paidAt && charge.paidAt < now ? charge.paidAt : now);
    }

    const set: Record<string, unknown> = { nextChargeDate: info.active ? info.nextDueDate : null };
    if (sub.status !== 'canceled') {
      if (!info.active) {
        Object.assign(set, { status: 'canceled', canceledAt: now, canceledBy: 'gateway', cancelReason: 'Encerrada no gateway de pagamento.' });
      } else {
        const last = charges.filter((c) => c.status !== 'expired').at(-1);
        set.status = last?.status === 'failed' ? 'past_due' : 'active';
      }
    }
    await this.subs.updateOne({ storeId, _id: id }, { $set: set });
  }

  /** Assinaturas que podem ter cobrança nova (todas as lojas: exceção consciente ao filtro por loja). */
  async sweep(now = new Date()) {
    const today = todayInBrazil(now);
    const due = await this.subs
      .find({
        status: { $in: ['active', 'past_due'] },
        $or: [{ nextChargeDate: { $lte: today } }, { checkedAt: { $lt: new Date(now.getTime() - STALE_MS) } }, { checkedAt: { $exists: false } }],
      })
      .setOptions({ crossTenant: true })
      .select('storeId')
      .limit(100)
      .lean();
    for (const s of due) {
      await this.sync(String(s.storeId), String(s._id), { now }).catch((err) => this.log.warn(`Assinatura ${String(s._id)}: ${(err as Error).message}`));
    }
    return due.length;
  }

  // ---------- Interno ----------

  /** Produto à venda por assinatura e a variação pedida. */
  private async subscribable(storeId: Types.ObjectId, variantId: string) {
    const variant = await this.variants.findOne({ storeId, _id: variantId, active: { $ne: false } }).lean();
    const product = variant && (await this.products.findOne({ storeId, _id: variant.productId, status: 'active' }).lean());
    if (!variant || !product) throw unprocessable('Este produto não está mais à venda.', { variantId: 'Indisponível.' });
    if (!product.subscription) throw unprocessable('Este produto não é vendido por assinatura.', { variantId: 'Não é assinatura.' });
    return { product: product as Product, variant: variant as Variant };
  }

  /**
   * Mês pago vira pedido pago. A vaga do mês é reservada antes (pela cobrança),
   * então avisos repetidos e a varredura nunca criam dois pedidos.
   */
  private async ship(store: Store, sub: Subscription, chargeId: string, dueDate: string, paidAt: Date) {
    const storeId = String(store._id);
    const id = String(sub._id);
    const fresh = await this.subs.findOne({ storeId, _id: id }).select('cycles').lean();
    const cycle = (fresh?.cycles.length ?? 0) + 1;
    const claimed = await this.subs.updateOne(
      { storeId, _id: id, 'cycles.chargeId': { $ne: chargeId } },
      { $push: { cycles: { cycle, chargeId, dueDate, paidAt, orderId: null, orderNumber: null } } },
    );
    if (claimed.modifiedCount !== 1) return;

    try {
      const a = sub.shipping.address;
      const order = await this.orders.create(
        storeId,
        {
          customer: sub.customer,
          address: {
            recipient: a.recipient ?? '',
            zip: a.zip ?? '',
            street: a.street ?? '',
            number: a.number ?? '',
            complement: a.complement ?? '',
            district: a.district ?? '',
            city: a.city ?? '',
            state: a.state ?? '',
          },
          items: [{ variantId: String(sub.variantId), quantity: 1 }],
          shippingCents: sub.shippingCents,
          payment: { method: 'card', installments: 1 },
          shipping: {
            carrier: sub.shipping.carrier,
            service: sub.shipping.service,
            deadlineDays: sub.shipping.deadlineDays ?? null,
            serviceId: sub.shipping.serviceId,
          },
          customerNote: `Assinatura mensal: envio do mês ${cycle}.`,
        },
        { at: paidAt, subscription: { id, cycle, unitPriceCents: sub.priceCents } },
      );
      await this.orderModel.updateOne(
        { storeId, _id: order.id },
        { $set: { accessToken: randomBytes(18).toString('base64url'), 'payment.provider': sub.gateway?.provider ?? 'asaas', 'payment.chargeId': chargeId } },
      );
      await this.orders.markPaid(storeId, order.id, { at: paidAt });
      await this.subs.updateOne(
        { storeId, _id: id, 'cycles.chargeId': chargeId },
        { $set: { 'cycles.$.orderId': oid(order.id), 'cycles.$.orderNumber': order.number } },
      );
    } catch (err) {
      // Devolve a vaga: a próxima conferência tenta de novo.
      await this.subs.updateOne({ storeId, _id: id }, { $pull: { cycles: { chargeId } } });
      this.log.error(`Loja ${storeId}, assinatura ${id}: pedido do mês ${cycle} não foi criado (${(err as Error).message}).`);
      throw err;
    }
  }

  private async cancel(storeId: string, sub: Subscription, by: CanceledBy, reason: string, now: Date) {
    const id = String(sub._id);
    if (sub.status === 'canceled') return sub;
    const store = await this.stores.findById(storeId).lean();
    if (!store) throw notFound('Loja não encontrada.');
    if (sub.gateway?.subscriptionId) {
      try {
        await this.gateway.cancelSubscription(this.payments.apiKeyOf(store as Store), sub.gateway.subscriptionId);
      } catch (err) {
        this.log.warn(`Loja ${storeId}, assinatura ${id}: cancelamento recusado no gateway (${(err as Error).message}).`);
        throw err instanceof GatewayError ? this.payments.toHttp(err) : err;
      }
    }
    const updated = await this.subs
      .findOneAndUpdate(
        { storeId, _id: id, status: { $ne: 'canceled' } },
        { $set: { status: 'canceled', canceledAt: now, canceledBy: by, cancelReason: reason, nextChargeDate: null } },
        { returnDocument: 'after' },
      )
      .lean();
    if (!updated) return this.load(storeId, id);
    if (by === 'customer') this.notifyStore(store as Store, updated as Subscription);
    return updated as Subscription;
  }

  /** E-mail para a loja quando a cliente cancela (em segundo plano: falha só vai para o log). */
  private notifyStore(store: Store, sub: Subscription) {
    this.lastDelivery = this.deliver(store, sub).catch((err: Error) => {
      this.log.warn(`Aviso de cancelamento da assinatura ${String(sub._id)} falhou: ${err.message}`);
    });
  }

  /** Último envio (para os testes esperarem o e-mail sair). */
  lastDelivery: Promise<void> = Promise.resolve();

  private async deliver(store: Store, sub: Subscription) {
    const to = await this.storeRecipients(store);
    if (!to.length) return;
    const product = `${sub.item.name}${sub.item.variantLabel ? ` (${sub.item.variantLabel})` : ''}`;
    const paid = sub.cycles.length;
    const { html, text } = renderNoticeEmail({
      storeName: store.name,
      heading: `${sub.customer.name} cancelou a assinatura`,
      intro: 'A cliente cancelou pelo site da loja. O gateway já parou de cobrar; os meses já pagos continuam valendo e devem ser enviados.',
      rows: [
        ['Cliente', `${sub.customer.name} <${sub.customer.email}>`],
        ['Produto', product],
        ['Mensalidade', brl(sub.totalCents)],
        ['Meses pagos', String(paid)],
        ['Cancelada em', brDateTime(sub.canceledAt ?? new Date())],
      ],
      link: { href: `${this.dashboardUrl()}/assinaturas/${String(sub._id)}`, label: 'Ver no painel' },
      footer: `Você recebeu este e-mail porque ele é o contato da loja ${store.name} na Opta Commerce.`,
    });
    await this.mailer.send({ to, subject: `Assinatura cancelada: ${sub.customer.name} (${sub.item.name})`, html, text });
  }

  private async storeRecipients(store: Store) {
    if (store.email) return [store.email];
    const owners = await this.memberships.find({ storeId: store._id, role: 'owner' }).select('userId').lean();
    const users = await this.users.find({ _id: { $in: owners.map((m) => m.userId) } }).select('email').lean();
    return users.map((u) => u.email);
  }

  private dashboardUrl() {
    const set = this.config.get('DASHBOARD_URL', { infer: true });
    if (set) return set.replace(/\/$/, '');
    return this.config.get('NODE_ENV', { infer: true }) === 'production'
      ? this.config.get('PUBLIC_URL', { infer: true }).replace(/\/$/, '')
      : 'http://localhost:5173';
  }

  private async load(storeId: string, id: string) {
    const sub = await this.subs.findOne({ storeId, _id: id }).lean();
    if (!sub) throw notFound('Assinatura não encontrada.');
    return sub as Subscription;
  }

  private row(s: Subscription) {
    return {
      id: String(s._id),
      status: s.status,
      customer: { id: String(s.customerId), name: s.customer.name, email: s.customer.email },
      product: {
        id: String(s.productId),
        name: s.item.name,
        variantLabel: s.item.variantLabel ?? '',
        image: s.item.imageKey ? this.uploads.url(s.item.imageKey) : null,
      },
      totalCents: s.totalCents,
      cyclesPaid: s.cycles.filter((c) => c.orderId).length,
      nextChargeDate: s.status === 'canceled' ? null : (s.nextChargeDate ?? null),
      startedAt: s.startedAt,
      canceledAt: s.canceledAt,
      canceledBy: s.canceledBy ?? null,
      city: s.shipping.address ? `${s.shipping.address.city}/${s.shipping.address.state}` : '',
    };
  }

  private customerView(s: Subscription) {
    return {
      id: String(s._id),
      status: s.status,
      product: { name: s.item.name, variantLabel: s.item.variantLabel ?? '', image: s.item.imageKey ? this.uploads.url(s.item.imageKey) : null },
      priceCents: s.priceCents,
      shippingCents: s.shippingCents,
      totalCents: s.totalCents,
      card: s.card,
      shipping: { carrier: s.shipping.carrier, service: s.shipping.service, address: s.shipping.address },
      cyclesPaid: s.cycles.filter((c) => c.orderId).length,
      nextChargeDate: s.status === 'canceled' ? null : (s.nextChargeDate ?? null),
      startedAt: s.startedAt,
      canceledAt: s.canceledAt,
    };
  }
}

const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

@Public()
@Controller('public/storefront/:slug')
export class StorefrontSubscriptionsController {
  constructor(private readonly subs: SubscriptionsService) {}

  @Post('subscriptions/shipping')
  @HttpCode(200)
  quote(@Param('slug', { schema: slugParam }) slug: string, @Body({ schema: subscriptionQuoteSchema }) dto: z.infer<typeof subscriptionQuoteSchema>) {
    return this.subs.quote(slug, dto);
  }

  @Post('subscriptions')
  subscribe(
    @Param('slug', { schema: slugParam }) slug: string,
    @Body({ schema: subscribeSchema }) dto: SubscribeDto,
    @Ip() ip: string,
    @Headers(SESSION_HEADER) session?: string,
  ) {
    return this.subs.subscribe(slug, dto, session, ip);
  }

  @Get('account/subscriptions')
  mine(@Param('slug', { schema: slugParam }) slug: string, @Headers(SESSION_HEADER) session?: string) {
    return this.subs.mine(slug, session);
  }

  @Post('account/subscriptions/:id/cancel')
  @HttpCode(200)
  cancel(@Param('slug', { schema: slugParam }) slug: string, @Param('id', { schema: objectId }) id: string, @Headers(SESSION_HEADER) session?: string) {
    return this.subs.cancelMine(slug, session, id);
  }
}

@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subs: SubscriptionsService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  list(@CurrentUser() user: AuthUser, @Query({ schema: listSubscriptionsQuery }) q: ListSubscriptionsQuery) {
    return this.subs.list(user.storeId, q);
  }

  @Get('summary')
  @Can(StorePolicy, 'operate')
  summary(@CurrentUser() user: AuthUser) {
    return this.subs.summary(user.storeId);
  }

  @Get(':id')
  @Can(StorePolicy, 'operate')
  detail(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    return this.subs.detail(user.storeId, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Can(StorePolicy, 'manage')
  cancel(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string, @Body({ schema: cancelSchema }) dto: z.infer<typeof cancelSchema>) {
    return this.subs.cancelByStore(user.storeId, id, dto.reason);
  }
}

