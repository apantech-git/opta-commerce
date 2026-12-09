import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { formatBRL } from '@opta/shared';
import type { ClientSession, Model, Types } from 'mongoose';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { conflict, isDuplicateKey, notFound, unprocessable } from '../common/errors.js';
import { cents, objectId, oid } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import { validate } from '../common/validation.js';
import { ORDER_MODEL, type Order, type OrderStatus } from '../orders/orders.schemas.js';
import { COUPON_MODEL, COUPON_TYPES, type Coupon, type CouponType } from './coupon.schema.js';
import { PARTNER_MODEL, type Partner } from './partner.schema.js';

/** Pedidos que viraram venda (pagos e adiante, sem os cancelados). */
const SOLD: OrderStatus[] = ['paid', 'preparing', 'shipped', 'delivered'];

const fields = {
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,30}$/, 'Use de 3 a 30 letras, números, hífen ou sublinhado, sem espaço.'),
  description: z.string().trim().max(140),
  type: z.enum(COUPON_TYPES),
  value: z.number().int().min(0),
  minSubtotalCents: cents,
  maxUses: z.number().int().min(1, 'Pelo menos 1 uso.').max(1_000_000).nullable(),
  oncePerCustomer: z.boolean(),
  firstOrderOnly: z.boolean(),
  startsAt: z.coerce.date().nullable(),
  endsAt: z.coerce.date().nullable(),
  active: z.boolean(),
  /** Parceiro que divulga o cupom e ganha comissão nas vendas com ele. */
  partnerId: objectId.nullable(),
};

/** Cupom completo e coerente: usado ao criar e, depois da mescla, ao editar. */
export const couponSchema = z
  .object({
    code: fields.code,
    description: fields.description.default(''),
    type: fields.type,
    value: fields.value.default(0),
    minSubtotalCents: fields.minSubtotalCents.default(0),
    maxUses: fields.maxUses.default(null),
    oncePerCustomer: fields.oncePerCustomer.default(false),
    firstOrderOnly: fields.firstOrderOnly.default(false),
    startsAt: fields.startsAt.default(null),
    endsAt: fields.endsAt.default(null),
    active: fields.active.default(true),
    partnerId: fields.partnerId.default(null),
  })
  .superRefine((c, ctx) => {
    if (c.type === 'percent' && (c.value < 1 || c.value > 100)) {
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'A porcentagem vai de 1 a 100.' });
    }
    if (c.type === 'fixed' && c.value < 1) {
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Informe o valor do desconto.' });
    }
    if (c.startsAt && c.endsAt && c.endsAt <= c.startsAt) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'O fim precisa ser depois do início.' });
    }
  })
  .transform((c) => (c.type === 'free_shipping' ? { ...c, value: 0 } : c));
export type CouponInput = z.input<typeof couponSchema>;
type CouponDto = z.output<typeof couponSchema>;

export const updateCouponSchema = z.object(fields).partial();
export type UpdateCouponDto = z.infer<typeof updateCouponSchema>;

export type CouponState = 'active' | 'scheduled' | 'paused' | 'expired' | 'exhausted';

/** Situação do cupom agora: pausado vence tudo, depois validade e limite de usos. */
export function couponState(c: Pick<Coupon, 'active' | 'startsAt' | 'endsAt' | 'maxUses' | 'usedCount'>, now = new Date()): CouponState {
  if (!c.active) return 'paused';
  if (c.endsAt && c.endsAt <= now) return 'expired';
  if (c.maxUses != null && c.usedCount >= c.maxUses) return 'exhausted';
  if (c.startsAt && c.startsAt > now) return 'scheduled';
  return 'active';
}

/** Desconto do cupom sobre um carrinho. Frete grátis desconta o frete. */
export function couponDiscount(c: { type: string; value: number }, subtotalCents: number, shippingCents: number) {
  if (c.type === 'percent') return { products: Math.round((subtotalCents * c.value) / 100), shipping: 0 };
  if (c.type === 'fixed') return { products: Math.min(c.value, subtotalCents), shipping: 0 };
  return { products: 0, shipping: shippingCents };
}

type Stats = { orders: number; revenueCents: number; discountCents: number };

@Injectable()
export class CouponsService {
  constructor(
    @InjectModel(COUPON_MODEL) private readonly coupons: Model<Coupon>,
    @InjectModel(ORDER_MODEL) private readonly orders: Model<Order>,
    @InjectModel(PARTNER_MODEL) private readonly partners: Model<Partner>,
  ) {}

  /** Todos os cupons da loja, com os resultados de cada um, e o resumo do topo. */
  async list(storeId: string) {
    const now = new Date();
    const [coupons, rows, sold] = await Promise.all([
      this.coupons.find({ storeId }).sort({ createdAt: -1, _id: -1 }).limit(500).lean(),
      this.orders.aggregate<{ _id: unknown } & Stats>([
        { $match: { storeId: oid(storeId), couponId: { $ne: null }, status: { $in: SOLD } } },
        {
          $group: {
            _id: '$couponId',
            orders: { $sum: 1 },
            revenueCents: { $sum: '$totalCents' },
            discountCents: { $sum: '$discountCents' },
          },
        },
      ]),
      this.orders.countDocuments({ storeId, status: { $in: SOLD } }),
    ]);
    const byId = new Map(rows.map((r) => [String(r._id), r]));
    const names = await this.partnerNames(storeId, coupons.map((c) => c.partnerId));
    const items = coupons.map((c) => this.toRow(c as Coupon, byId.get(String(c._id)), names, now));
    const withCoupon = rows.reduce((n, r) => n + r.orders, 0);
    return {
      items,
      summary: {
        active: items.filter((c) => c.state === 'active').length,
        orders: withCoupon,
        revenueCents: rows.reduce((n, r) => n + r.revenueCents, 0),
        discountCents: rows.reduce((n, r) => n + r.discountCents, 0),
        /** Parte das vendas feitas com cupom, de 0 a 1. */
        share: sold ? withCoupon / sold : 0,
      },
    };
  }

  async get(storeId: string, id: string) {
    const c = await this.coupons.findOne({ storeId, _id: id }).lean();
    if (!c) throw notFound('Cupom não encontrado.');
    return this.toRow(c as Coupon, await this.stats(storeId, c._id), await this.partnerNames(storeId, [c.partnerId]));
  }

  async create(storeId: string, raw: CouponInput) {
    const dto = validate(couponSchema, raw);
    await this.assertPartner(storeId, dto.partnerId);
    try {
      const [c] = await this.coupons.create([{ ...dto, storeId: oid(storeId) }]);
      return this.toRow(c!.toObject() as Coupon, undefined, await this.partnerNames(storeId, [c!.partnerId]));
    } catch (err) {
      throw this.duplicate(err);
    }
  }

  async update(storeId: string, id: string, patch: UpdateCouponDto) {
    const current = await this.coupons.findOne({ storeId, _id: id }).lean();
    if (!current) throw notFound('Cupom não encontrado.');
    // Valida o cupom inteiro como vai ficar, não só os campos enviados.
    const merged: CouponDto = validate(couponSchema, { ...this.editable(current as Coupon), ...patch });
    if (patch.partnerId) await this.assertPartner(storeId, patch.partnerId);
    try {
      const c = await this.coupons.findOneAndUpdate({ storeId, _id: id }, { $set: merged }, { returnDocument: 'after' }).lean();
      if (!c) throw notFound('Cupom não encontrado.');
      return this.toRow(c as Coupon, await this.stats(storeId, c._id), await this.partnerNames(storeId, [c.partnerId]));
    } catch (err) {
      throw this.duplicate(err);
    }
  }

  /** Só some quem nunca entrou num pedido; o histórico dos pedidos aponta para o cupom. */
  async remove(storeId: string, id: string) {
    const c = await this.coupons.findOne({ storeId, _id: id }).lean();
    if (!c) throw notFound('Cupom não encontrado.');
    if (await this.orders.exists({ storeId, couponId: c._id })) {
      throw conflict('COUPON_USED', 'Este cupom já foi usado em pedidos. Pause o cupom em vez de excluir.');
    }
    await this.coupons.deleteOne({ storeId, _id: c._id });
  }

  /**
   * Aplica o cupom a um pedido que está nascendo, dentro da transação dele:
   * confere as regras e conta o uso (sem passar do limite). Recusa com a
   * mensagem que o cliente vai ver no checkout.
   */
  async redeem(
    storeId: string,
    rawCode: string,
    cart: { subtotalCents: number; shippingCents: number; email: string },
    session: ClientSession,
    now = new Date(),
  ) {
    const code = rawCode.trim().toUpperCase();
    const refuse = (message: string) => unprocessable(message, { couponCode: message });
    const c = await this.coupons.findOne({ storeId, code }).session(session).lean();
    if (!c) throw refuse('Cupom não encontrado.');

    const state = couponState(c as Coupon, now);
    if (state === 'paused') throw refuse('Este cupom não está valendo agora.');
    if (state === 'scheduled') throw refuse('Este cupom ainda não começou a valer.');
    if (state === 'expired') throw refuse('Este cupom expirou.');
    if (state === 'exhausted') throw refuse('Este cupom já esgotou.');
    if (cart.subtotalCents < c.minSubtotalCents) {
      throw refuse(`Cupom válido em compras a partir de ${formatBRL(c.minSubtotalCents)} em produtos.`);
    }

    const mine = { storeId, 'customer.email': cart.email, status: { $ne: 'canceled' as const } };
    if (c.firstOrderOnly && (await this.orders.exists(mine).session(session))) {
      throw refuse('Este cupom vale só na primeira compra.');
    }
    if (c.oncePerCustomer && (await this.orders.exists({ ...mine, couponId: c._id }).session(session))) {
      throw refuse('Você já usou este cupom.');
    }

    // O limite é conferido na própria gravação: dois pedidos ao mesmo tempo não passam do máximo.
    const counted = await this.coupons.updateOne(
      {
        storeId,
        _id: c._id,
        active: true,
        maxUses: c.maxUses,
        ...(c.maxUses != null && { usedCount: { $lt: c.maxUses } }),
      },
      { $inc: { usedCount: 1 } },
      { session },
    );
    if (counted.modifiedCount !== 1) throw refuse('Este cupom já esgotou.');

    const partner = c.partnerId
      ? await this.partners.findOne({ storeId, _id: c.partnerId }).select('commissionBps').session(session).lean()
      : null;
    return {
      coupon: c as Coupon,
      discount: couponDiscount(c, cart.subtotalCents, cart.shippingCents),
      partner: partner ? { id: partner._id, commissionBps: partner.commissionBps } : null,
    };
  }

  /** Pedido cancelado devolve o uso ao cupom. */
  async release(storeId: string, couponId: Types.ObjectId, session: ClientSession) {
    await this.coupons.updateOne({ storeId, _id: couponId, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } }, { session });
  }

  private async stats(storeId: string, couponId: unknown): Promise<Stats | undefined> {
    const [s] = await this.orders.aggregate<Stats>([
      { $match: { storeId: oid(storeId), couponId, status: { $in: SOLD } } },
      { $group: { _id: null, orders: { $sum: 1 }, revenueCents: { $sum: '$totalCents' }, discountCents: { $sum: '$discountCents' } } },
    ]);
    return s;
  }

  private editable(c: Coupon) {
    return {
      code: c.code,
      description: c.description,
      type: c.type as CouponType,
      value: c.value,
      minSubtotalCents: c.minSubtotalCents,
      maxUses: c.maxUses ?? null,
      oncePerCustomer: c.oncePerCustomer,
      firstOrderOnly: c.firstOrderOnly,
      startsAt: c.startsAt ?? null,
      endsAt: c.endsAt ?? null,
      active: c.active,
      partnerId: c.partnerId ? String(c.partnerId) : null,
    };
  }

  private toRow(c: Coupon, s?: Stats, partners = new Map<string, string>(), now = new Date()) {
    const partnerId = c.partnerId ? String(c.partnerId) : null;
    return {
      id: String(c._id),
      ...this.editable(c),
      partner: partnerId ? { id: partnerId, name: partners.get(partnerId) ?? '' } : null,
      usedCount: c.usedCount,
      state: couponState(c, now),
      createdAt: c.createdAt,
      /** Vendas (pedidos pagos, sem cancelados) que usaram o cupom. */
      stats: { orders: s?.orders ?? 0, revenueCents: s?.revenueCents ?? 0, discountCents: s?.discountCents ?? 0 },
    };
  }

  private async partnerNames(storeId: string, ids: unknown[]) {
    const wanted = [...new Set(ids.filter(Boolean).map(String))];
    if (!wanted.length) return new Map<string, string>();
    const list = await this.partners.find({ storeId, _id: { $in: wanted } }).select('name').lean();
    return new Map(list.map((p) => [String(p._id), p.name]));
  }

  private async assertPartner(storeId: string, partnerId: string | null | undefined) {
    if (partnerId && !(await this.partners.exists({ storeId, _id: partnerId }))) {
      throw unprocessable('Parceiro não encontrado.', { partnerId: 'Parceiro não encontrado.' });
    }
  }

  private duplicate(err: unknown) {
    if (isDuplicateKey(err)) {
      return conflict('COUPON_CODE_TAKEN', 'Já existe um cupom com esse código.', { code: 'Código em uso.' });
    }
    return err;
  }
}

@Controller('coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  list(@CurrentUser() user: AuthUser) {
    return this.coupons.list(user.storeId);
  }

  @Get(':id')
  @Can(StorePolicy, 'operate')
  get(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    return this.coupons.get(user.storeId, id);
  }

  @Post()
  @Can(StorePolicy, 'operate')
  create(@CurrentUser() user: AuthUser, @Body({ schema: couponSchema }) dto: CouponInput) {
    return this.coupons.create(user.storeId, dto);
  }

  @Patch(':id')
  @Can(StorePolicy, 'operate')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: objectId }) id: string,
    @Body({ schema: updateCouponSchema }) dto: UpdateCouponDto,
  ) {
    return this.coupons.update(user.storeId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @Can(StorePolicy, 'operate')
  async remove(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    await this.coupons.remove(user.storeId, id);
  }
}
