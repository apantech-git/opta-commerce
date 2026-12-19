import { platformFee } from '@opta/shared';
import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Connection, Model, Types } from 'mongoose';
import { z } from 'zod';
import {
  PRODUCT_MODEL,
  type Product,
  STOCK_MOVEMENT_MODEL,
  type StockMovement,
  VARIANT_MODEL,
  type Variant,
} from '../catalog/catalog.schemas.js';
import { CouponsService } from '../coupons/coupons.js';
import { partnerCommission } from '../coupons/partners.js';
import { conflict, notFound, unprocessable } from '../common/errors.js';
import { cents, escapeRegex, objectId, oid, type Page, pageQuery } from '../common/schemas.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { USER_MODEL, type User } from '../users/user.schema.js';
import {
  CUSTOMER_MODEL,
  type Customer,
  ORDER_MODEL,
  ORDER_STATUS,
  type Order,
  type OrderStatus,
  PAYMENT_METHODS,
} from './orders.schemas.js';

const digits = (max: number) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ''))
    .pipe(z.string().max(max));

export const addressInput = z.object({
  recipient: z.string().trim().max(120).default(''),
  zip: digits(8).pipe(z.string().length(8, 'CEP com 8 dígitos.')),
  street: z.string().trim().min(1).max(160),
  number: z.string().trim().min(1).max(20),
  complement: z.string().trim().max(80).default(''),
  district: z.string().trim().min(1).max(80),
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().toUpperCase().length(2, 'UF com 2 letras.'),
});

/** Pedido novo. Hoje usado pelos dados de exemplo; depois, pelo checkout da loja. */
export const createOrderSchema = z
  .object({
    customer: z.object({
      name: z.string().trim().min(2).max(120),
      email: z.email().toLowerCase().trim(),
      phone: digits(13).default(''),
      document: digits(11)
        .refine((v) => v === '' || v.length === 11, 'CPF com 11 dígitos.')
        .default(''),
      marketingOptIn: z.boolean().default(false),
    }),
    address: addressInput,
    items: z
      .array(z.object({ variantId: objectId, quantity: z.number().int().min(1).max(100) }))
      .min(1, 'O pedido precisa de pelo menos um item.')
      .max(50),
    shippingCents: cents.default(0),
    discountCents: cents.default(0),
    /** Código digitado pelo cliente no checkout. O desconto é calculado aqui, nunca vem pronto. */
    couponCode: z.string().trim().max(30).optional(),
    payment: z.object({
      method: z.enum(PAYMENT_METHODS),
      installments: z.number().int().min(1).max(12).default(1),
    }),
    shipping: z
      .object({
        carrier: z.string().trim().max(40).default(''),
        service: z.string().trim().max(60).default(''),
        deadlineDays: z.number().int().min(0).max(90).nullable().default(null),
        serviceId: z.string().trim().max(20).default(''),
      })
      .default({ carrier: '', service: '', deadlineDays: null, serviceId: '' }),
    customerNote: z.string().trim().max(500).default(''),
  })
  .refine((o) => o.payment.method === 'card' || o.payment.installments === 1, {
    message: 'Pix é sempre à vista.',
    path: ['payment', 'installments'],
  });
export type CreateOrderInput = z.input<typeof createOrderSchema>;
type CreateOrderDto = z.output<typeof createOrderSchema>;

/** Filtro "para enviar": pagos e em separação. */
export const listOrdersQuery = pageQuery.extend({
  status: z.enum([...ORDER_STATUS, 'to_ship']).optional(),
  search: z.string().trim().max(100).optional(),
  customerId: objectId.optional(),
});
export type ListOrdersQuery = z.infer<typeof listOrdersQuery>;

/** Mudanças que a equipe faz pelo painel. Pago vem do gateway (ou de `markPaid`). */
export const changeStatusSchema = z.object({
  status: z.enum(['preparing', 'shipped', 'delivered', 'canceled']),
  trackingCode: z.string().trim().max(40).optional(),
  note: z.string().trim().max(300).default(''),
});
export type ChangeStatusDto = z.infer<typeof changeStatusSchema>;

/** Para onde cada status pode ir pelo painel. */
export const NEXT_STATUS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['canceled'],
  paid: ['preparing', 'shipped', 'canceled'],
  preparing: ['shipped', 'canceled'],
  shipped: ['delivered'],
  delivered: [],
  canceled: [],
};

const STATUS_NAME: Record<OrderStatus, string> = {
  pending: 'aguardando pagamento',
  paid: 'pago',
  preparing: 'em separação',
  shipped: 'enviado',
  delivered: 'entregue',
  canceled: 'cancelado',
};

export const variantLabel = (v: Pick<Variant, 'options'>) => {
  const opts = v.options instanceof Map ? [...v.options.values()] : Object.values(v.options ?? {});
  return opts.length ? opts.join(' / ') : '';
};

/** Linha de pedido para listas (pedidos e ficha do cliente). `url` monta o endereço das fotos. */
export function toOrderRow(o: Order, url: (key: string) => string) {
  return {
    id: String(o._id),
    number: o.number,
    placedAt: o.placedAt,
    status: o.status as OrderStatus,
    customer: { id: String(o.customerId), name: o.customer.name, email: o.customer.email },
    itemsCount: o.items.reduce((n, i) => n + i.quantity, 0),
    firstItem: o.items[0]?.name ?? '',
    /** Fotos dos primeiros itens (para as miniaturas do quadro). */
    thumbs: o.items.slice(0, 3).map((i) => (i.imageKey ? url(i.imageKey) : null)),
    payment: { method: o.payment.method, installments: o.payment.installments },
    city: o.shipping.address ? `${o.shipping.address.city}/${o.shipping.address.state}` : '',
    totalCents: o.totalCents,
    /** Envio do mês de uma assinatura (null em compra avulsa). */
    subscription: o.subscriptionId ? { id: String(o.subscriptionId), cycle: o.subscriptionCycle ?? 1 } : null,
  };
}

type Opts = { at?: Date; userId?: string | null };
/**
 * Envio do mês de uma assinatura: já foi cobrado, então o pedido nasce mesmo
 * sem estoque (o item fica marcado para a loja repor antes de enviar).
 */
type CreateOpts = Opts & { subscription?: { id: string; cycle: number; unitPriceCents: number } };

@Injectable()
export class OrdersService {
  constructor(
    @InjectModel(ORDER_MODEL) private readonly orders: Model<Order>,
    @InjectModel(CUSTOMER_MODEL) private readonly customers: Model<Customer>,
    @InjectModel(VARIANT_MODEL) private readonly variants: Model<Variant>,
    @InjectModel(PRODUCT_MODEL) private readonly products: Model<Product>,
    @InjectModel(STOCK_MOVEMENT_MODEL) private readonly movements: Model<StockMovement>,
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    @InjectConnection() private readonly connection: Connection,
    private readonly uploads: UploadsService,
    private readonly coupons: CouponsService,
  ) {}

  /**
   * Cria o pedido aguardando pagamento: reserva o estoque de cada item (nunca
   * além do disponível), numera o pedido e cria ou atualiza o cliente, tudo
   * numa transação. Sem estoque para um item, nada é gravado.
   */
  async create(storeId: string, raw: CreateOrderInput, opts: CreateOpts = {}) {
    const input: CreateOrderDto = createOrderSchema.parse(raw);
    const at = opts.at ?? new Date();

    // Linhas repetidas da mesma variação viram uma só.
    const wanted = new Map<string, number>();
    for (const i of input.items) wanted.set(i.variantId, (wanted.get(i.variantId) ?? 0) + i.quantity);

    let orderId = '';
    await this.connection.transaction(async (session) => {
      const variants = await this.variants
        // Assinatura: o mês já foi cobrado, então vale mesmo se a loja tirou o produto de venda.
        .find({ storeId, _id: { $in: [...wanted.keys()] }, ...(!opts.subscription && { active: true }) })
        .session(session)
        .lean();
      const byId = new Map(variants.map((v) => [String(v._id), v as Variant]));
      const products = await this.products
        .find({ storeId, _id: { $in: variants.map((v) => v.productId) }, ...(!opts.subscription && { status: 'active' }) })
        .session(session)
        .lean();
      const productById = new Map(products.map((p) => [String(p._id), p as Product]));

      const items = [];
      for (const [variantId, quantity] of wanted) {
        const v = byId.get(variantId);
        const p = v && productById.get(String(v.productId));
        if (!v || !p) throw unprocessable('Um dos itens não está mais à venda.', { items: variantId });
        const reserved = await this.variants.updateOne(
          { storeId, _id: v._id, $expr: { $gte: [{ $subtract: ['$stock', '$reserved'] }, quantity] } },
          { $inc: { reserved: quantity } },
          { session },
        );
        const backorder = reserved.modifiedCount !== 1 && !!opts.subscription;
        if (reserved.modifiedCount !== 1 && !backorder) {
          const label = variantLabel(v);
          throw conflict('INSUFFICIENT_STOCK', `Sem estoque suficiente de ${p.name}${label ? ` (${label})` : ''}.`, {
            items: variantId,
          });
        }
        items.push({
          productId: p._id,
          variantId: v._id,
          name: p.name,
          variantLabel: variantLabel(v),
          sku: v.sku ?? null,
          imageKey: p.images?.[0]?.key ?? null,
          // Assinatura: o preço combinado na adesão, mesmo que a loja mude o preço depois.
          unitPriceCents: opts.subscription?.unitPriceCents ?? v.priceCents,
          quantity,
          totalCents: (opts.subscription?.unitPriceCents ?? v.priceCents) * quantity,
          ...(backorder && { backorder: true }),
        });
      }

      const subtotalCents = items.reduce((s, i) => s + i.totalCents, 0);
      const applied = input.couponCode
        ? await this.coupons.redeem(
            storeId,
            input.couponCode,
            { subtotalCents, shippingCents: input.shippingCents, email: input.customer.email },
            session,
            at,
          )
        : null;
      const productsOff = input.discountCents + (applied?.discount.products ?? 0);
      if (productsOff > subtotalCents) {
        throw unprocessable('O desconto passa do valor dos produtos.', { discountCents: 'Maior que o subtotal.' });
      }
      const discountCents = productsOff + (applied?.discount.shipping ?? 0);
      const totalCents = subtotalCents - discountCents + input.shippingCents;

      const store = await this.stores
        .findOneAndUpdate({ _id: storeId }, { $inc: { orderSeq: 1 } }, { returnDocument: 'after', session })
        .lean();
      if (!store) throw notFound('Loja não encontrada.');

      const c = input.customer;
      const customer = await this.customers
        .findOneAndUpdate(
          { storeId, email: c.email },
          {
            $set: {
              name: c.name,
              address: input.address,
              ...(c.phone && { phone: c.phone }),
              ...(c.document && { document: c.document }),
              ...(c.marketingOptIn && { marketingOptIn: true }),
            },
            $setOnInsert: { firstOrderAt: at },
            $max: { lastOrderAt: at },
          },
          { upsert: true, returnDocument: 'after', session },
        )
        .lean();

      const [order] = await this.orders.create(
        [
          {
            storeId: oid(storeId),
            number: store.orderSeq,
            customerId: customer!._id,
            customer: { name: c.name, email: c.email, phone: c.phone, document: c.document },
            items,
            subtotalCents,
            shippingCents: input.shippingCents,
            discountCents,
            couponId: applied?.coupon._id ?? null,
            couponCode: applied?.coupon.code ?? '',
            partnerId: applied?.partner?.id ?? null,
            partnerCommissionCents: applied?.partner ? partnerCommission(subtotalCents - productsOff, applied.partner.commissionBps) : 0,
            totalCents,
            platformFeeCents: platformFee(totalCents),
            status: 'pending',
            payment: { method: input.payment.method, installments: input.payment.installments },
            shipping: { address: input.address, ...input.shipping },
            customerNote: input.customerNote,
            ...(opts.subscription && { subscriptionId: oid(opts.subscription.id), subscriptionCycle: opts.subscription.cycle }),
            placedAt: at,
            events: [{ status: 'pending', at, userId: null, note: '' }],
          },
        ],
        { session },
      );
      orderId = String(order!._id);
    });
    return this.get(storeId, orderId);
  }

  /**
   * Pagamento aprovado (webhook do gateway, depois): a reserva vira baixa
   * definitiva do físico, com histórico, e a compra entra nos números do cliente.
   */
  async markPaid(storeId: string, orderId: string, opts: Opts = {}) {
    const at = opts.at ?? new Date();
    await this.connection.transaction(async (session) => {
      const order = await this.orders
        .findOneAndUpdate(
          { storeId, _id: orderId, status: 'pending' },
          {
            $set: { status: 'paid', 'payment.paidAt': at },
            $push: { events: { status: 'paid', at, userId: opts.userId ? oid(opts.userId) : null, note: '' } },
          },
          { returnDocument: 'after', session },
        )
        .lean();
      if (!order) await this.refuse(storeId, orderId, 'paid', session);

      for (const item of order!.items) {
        if (item.backorder) continue;
        const v = await this.variants
          .findOneAndUpdate(
            { storeId, _id: item.variantId, reserved: { $gte: item.quantity }, stock: { $gte: item.quantity } },
            { $inc: { stock: -item.quantity, reserved: -item.quantity } },
            { returnDocument: 'after', session },
          )
          .lean();
        if (!v) throw conflict('STOCK_MISMATCH', `A reserva de ${item.name} não confere com o estoque.`);
        await this.movement(storeId, order!, item, 'sale', -item.quantity, v.stock, at, opts.userId, session);
      }

      await this.customers.updateOne(
        { storeId, _id: order!.customerId },
        { $inc: { ordersCount: 1, totalSpentCents: order!.totalCents } },
        { session },
      );
    });
    return this.get(storeId, orderId);
  }

  /** Separação, envio, entrega e cancelamento, feitos pela equipe no painel. */
  async changeStatus(storeId: string, orderId: string, dto: ChangeStatusDto, opts: Opts = {}) {
    const at = opts.at ?? new Date();
    const userId = opts.userId ? oid(opts.userId) : null;
    await this.connection.transaction(async (session) => {
      const current = await this.orders.findOne({ storeId, _id: orderId }).session(session).lean();
      if (!current) throw notFound('Pedido não encontrado.');
      const from = current.status as OrderStatus;
      if (!NEXT_STATUS[from].includes(dto.status)) {
        throw conflict(
          'INVALID_STATUS',
          `Um pedido ${STATUS_NAME[from]} não pode ir para ${STATUS_NAME[dto.status]}.`,
        );
      }

      const set: Record<string, unknown> = { status: dto.status };
      if (dto.status === 'shipped') {
        set['shipping.shippedAt'] = at;
        if (dto.trackingCode !== undefined) set['shipping.trackingCode'] = dto.trackingCode.toUpperCase();
      }
      if (dto.status === 'delivered') set['shipping.deliveredAt'] = at;
      if (dto.status === 'canceled') set.cancelReason = dto.note;

      // Só grava se ninguém mudou o status desde a leitura.
      const order = await this.orders
        .findOneAndUpdate(
          { storeId, _id: orderId, status: from },
          { $set: set, $push: { events: { status: dto.status, at, userId, note: dto.note } } },
          { returnDocument: 'after', session },
        )
        .lean();
      if (!order) throw conflict('ORDER_CHANGED', 'O pedido mudou enquanto você mexia. Recarregue e tente de novo.');

      if (dto.status !== 'canceled') return;
      if (order.couponId) await this.coupons.release(storeId, order.couponId, session);
      if (from === 'pending') {
        // Não pagou: só libera a reserva.
        for (const item of order.items) {
          if (item.backorder) continue;
          await this.variants.updateOne(
            { storeId, _id: item.variantId, reserved: { $gte: item.quantity } },
            { $inc: { reserved: -item.quantity } },
            { session },
          );
        }
        return;
      }
      // Já pago e ainda não enviado: a mercadoria volta para o estoque e sai dos números do cliente.
      for (const item of order.items) {
        if (item.backorder) continue;
        const v = await this.variants
          .findOneAndUpdate(
            { storeId, _id: item.variantId },
            { $inc: { stock: item.quantity } },
            { returnDocument: 'after', session },
          )
          .lean();
        if (v) await this.movement(storeId, order, item, 'cancel', item.quantity, v.stock, at, opts.userId, session);
      }
      await this.customers.updateOne(
        { storeId, _id: order.customerId },
        { $inc: { ordersCount: -1, totalSpentCents: -order.totalCents } },
        { session },
      );
    });
    return this.get(storeId, orderId);
  }

  async list(storeId: string, q: ListOrdersQuery): Promise<Page<ReturnType<typeof toOrderRow>>> {
    const filter: Record<string, unknown> = { storeId };
    if (q.status === 'to_ship') filter.status = { $in: ['paid', 'preparing'] };
    else if (q.status) filter.status = q.status;
    if (q.customerId) filter.customerId = q.customerId;
    if (q.search) {
      const n = /^#?\s*(\d{1,9})$/.exec(q.search);
      const rx = new RegExp(escapeRegex(q.search), 'i');
      filter.$or = [{ 'customer.name': rx }, { 'customer.email': rx }, ...(n ? [{ number: Number(n[1]) }] : [])];
    }
    const [items, total] = await Promise.all([
      this.orders
        .find(filter)
        .sort({ placedAt: -1, _id: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .lean(),
      this.orders.countDocuments(filter),
    ]);
    return { items: items.map((o) => toOrderRow(o as Order, (k) => this.uploads.url(k))), total, page: q.page, limit: q.limit };
  }

  /** Quantos pedidos em cada status (abas e o número no menu). */
  async summary(storeId: string) {
    const rows = await this.orders.aggregate<{ _id: OrderStatus; n: number }>([
      { $match: { storeId: oid(storeId) } },
      { $group: { _id: '$status', n: { $sum: 1 } } },
    ]);
    const counts = Object.fromEntries(ORDER_STATUS.map((s) => [s, 0])) as Record<OrderStatus, number>;
    for (const r of rows) counts[r._id] = r.n;
    return { ...counts, toShip: counts.paid + counts.preparing, total: rows.reduce((s, r) => s + r.n, 0) };
  }

  async get(storeId: string, id: string) {
    const o = await this.orders.findOne({ storeId, _id: id }).lean();
    if (!o) throw notFound('Pedido não encontrado.');
    const userIds = [...new Set(o.events.map((e) => e.userId).filter(Boolean).map(String))];
    const users = userIds.length ? await this.users.find({ _id: { $in: userIds } }).select('name').lean() : [];
    const names = new Map(users.map((u) => [String(u._id), u.name]));
    const status = o.status as OrderStatus;
    return {
      ...toOrderRow(o as Order, (k) => this.uploads.url(k)),
      customer: { id: String(o.customerId), ...o.customer },
      items: o.items.map((i) => ({
        productId: String(i.productId),
        variantId: String(i.variantId),
        name: i.name,
        variantLabel: i.variantLabel,
        sku: i.sku ?? null,
        image: i.imageKey ? this.uploads.url(i.imageKey) : null,
        unitPriceCents: i.unitPriceCents,
        quantity: i.quantity,
        totalCents: i.totalCents,
        backorder: !!i.backorder,
      })),
      subtotalCents: o.subtotalCents,
      shippingCents: o.shippingCents,
      discountCents: o.discountCents,
      couponCode: o.couponCode ?? '',
      platformFeeCents: o.platformFeeCents,
      payment: { method: o.payment.method, installments: o.payment.installments, paidAt: o.payment.paidAt ?? null },
      shipping: {
        address: o.shipping.address,
        carrier: o.shipping.carrier,
        service: o.shipping.service,
        deadlineDays: o.shipping.deadlineDays ?? null,
        trackingCode: o.shipping.trackingCode,
        shippedAt: o.shipping.shippedAt ?? null,
        deliveredAt: o.shipping.deliveredAt ?? null,
      },
      customerNote: o.customerNote,
      cancelReason: o.cancelReason,
      next: NEXT_STATUS[status],
      events: o.events.map((e) => ({
        status: e.status as OrderStatus,
        at: e.at,
        note: e.note,
        user: e.userId ? { id: String(e.userId), name: names.get(String(e.userId)) ?? '' } : null,
      })),
    };
  }

  /** Recusa a mudança com o motivo certo: pedido inexistente ou em outro status. */
  private async refuse(storeId: string, orderId: string, to: OrderStatus, session: ClientSession): Promise<never> {
    const o = await this.orders.findOne({ storeId, _id: orderId }).session(session).lean();
    if (!o) throw notFound('Pedido não encontrado.');
    throw conflict('INVALID_STATUS', `Um pedido ${STATUS_NAME[o.status as OrderStatus]} não pode ir para ${STATUS_NAME[to]}.`);
  }

  private movement(
    storeId: string,
    order: Pick<Order, '_id' | 'number'>,
    item: { variantId: Types.ObjectId; productId: Types.ObjectId },
    type: 'sale' | 'cancel',
    delta: number,
    balanceAfter: number,
    at: Date,
    userId: string | null | undefined,
    session: ClientSession,
  ) {
    return this.movements.create(
      [
        {
          storeId: oid(storeId),
          variantId: item.variantId,
          productId: item.productId,
          type,
          delta,
          balanceAfter,
          note: `Pedido #${order.number}`,
          userId: userId ? oid(userId) : null,
          orderId: order._id,
          at,
        },
      ],
      { session },
    );
  }
}
