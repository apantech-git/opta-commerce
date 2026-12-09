import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { formatBRL } from '@opta/shared';
import type { Model } from 'mongoose';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { conflict, notFound, unprocessable } from '../common/errors.js';
import { cents, objectId, oid } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import { validate } from '../common/validation.js';
import { ORDER_MODEL, type Order, type OrderStatus } from '../orders/orders.schemas.js';
import { USER_MODEL, type User } from '../users/user.schema.js';
import { COUPON_MODEL, type Coupon } from './coupon.schema.js';
import { couponState } from './coupons.js';
import {
  PARTNER_KINDS,
  PARTNER_MODEL,
  PARTNER_PAYOUT_MODEL,
  type Partner,
  type PartnerPayout,
} from './partner.schema.js';

/** Pedidos que viraram venda e geram comissão (pagos e adiante, sem cancelados). */
const SOLD: OrderStatus[] = ['paid', 'preparing', 'shipped', 'delivered'];

const digits = (max: number) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(/\D/g, ''))
    .pipe(z.string().max(max));

const fields = {
  name: z.string().trim().min(2, 'Informe o nome do parceiro.').max(120),
  kind: z.enum(PARTNER_KINDS),
  contactName: z.string().trim().max(120),
  email: z.union([z.literal(''), z.email('E-mail inválido.').toLowerCase().trim()]),
  phone: digits(13),
  document: digits(14).refine((v) => v === '' || v.length === 11 || v.length === 14, 'CPF com 11 ou CNPJ com 14 dígitos.'),
  pixKey: z.string().trim().max(140),
  /** Comissão em centésimos de por cento (1000 = 10%), até 50%. */
  commissionBps: z.number().int().min(0).max(5000, 'Até 50%.'),
  notes: z.string().trim().max(1000),
  active: z.boolean(),
};

export const partnerSchema = z.object({
  name: fields.name,
  kind: fields.kind.default('store'),
  contactName: fields.contactName.default(''),
  email: fields.email.default(''),
  phone: fields.phone.default(''),
  document: fields.document.default(''),
  pixKey: fields.pixKey.default(''),
  commissionBps: fields.commissionBps.default(0),
  notes: fields.notes.default(''),
  active: fields.active.default(true),
});
export type PartnerInput = z.input<typeof partnerSchema>;
export const updatePartnerSchema = z.object(fields).partial();
export type UpdatePartnerDto = z.infer<typeof updatePartnerSchema>;

export const payoutSchema = z.object({
  amountCents: cents.min(1, 'Informe o valor do repasse.'),
  paidAt: z.coerce.date().optional(),
  note: z.string().trim().max(300).default(''),
});
export type PayoutInput = z.input<typeof payoutSchema>;

type Stats = { orders: number; revenueCents: number; discountCents: number; commissionCents: number };
const emptyStats: Stats = { orders: 0, revenueCents: 0, discountCents: 0, commissionCents: 0 };

/** Comissão de uma venda: a porcentagem do parceiro sobre os produtos, já com o desconto. */
export function partnerCommission(productsCents: number, commissionBps: number) {
  return Math.round((Math.max(0, productsCents) * commissionBps) / 10_000);
}

@Injectable()
export class PartnersService {
  constructor(
    @InjectModel(PARTNER_MODEL) private readonly partners: Model<Partner>,
    @InjectModel(PARTNER_PAYOUT_MODEL) private readonly payouts: Model<PartnerPayout>,
    @InjectModel(COUPON_MODEL) private readonly coupons: Model<Coupon>,
    @InjectModel(ORDER_MODEL) private readonly orders: Model<Order>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
  ) {}

  /** Parceiros com as vendas, a comissão, o que já foi pago e o saldo de cada um. */
  async list(storeId: string) {
    const [partners, sales, paid, coupons] = await Promise.all([
      this.partners.find({ storeId }).sort({ active: -1, name: 1 }).lean(),
      this.salesBy(storeId),
      this.paidBy(storeId),
      this.coupons.find({ storeId, partnerId: { $ne: null } }).select('code partnerId').sort({ code: 1 }).lean(),
    ]);
    const codes = new Map<string, string[]>();
    for (const c of coupons) codes.set(String(c.partnerId), [...(codes.get(String(c.partnerId)) ?? []), c.code]);
    const items = partners.map((p) => {
      const id = String(p._id);
      return { ...this.toRow(p as Partner, sales.get(id), paid.get(id) ?? 0), coupons: codes.get(id) ?? [] };
    });
    const sum = (fn: (i: (typeof items)[number]) => number) => items.reduce((n, i) => n + fn(i), 0);
    return {
      items,
      summary: {
        active: items.filter((p) => p.active).length,
        orders: sum((p) => p.stats.orders),
        revenueCents: sum((p) => p.stats.revenueCents),
        paidCents: sum((p) => p.paidCents),
        balanceCents: sum((p) => p.balanceCents),
      },
    };
  }

  async get(storeId: string, id: string) {
    const p = await this.find(storeId, id);
    const [sales, paid, coupons] = await Promise.all([
      this.salesBy(storeId, p._id),
      this.paidBy(storeId, p._id),
      this.coupons.find({ storeId, partnerId: p._id }).sort({ createdAt: -1 }).lean(),
    ]);
    const now = new Date();
    return {
      ...this.toRow(p, sales.get(id), paid.get(id) ?? 0),
      coupons: coupons.map((c) => ({
        id: String(c._id),
        code: c.code,
        type: c.type,
        value: c.value,
        usedCount: c.usedCount,
        state: couponState(c as Coupon, now),
      })),
    };
  }

  /**
   * Extrato do parceiro: cada venda com cupom dele (com a comissão) e cada
   * repasse, do mais novo ao mais antigo, com o saldo depois de cada linha.
   * Pedidos aguardando pagamento ou cancelados aparecem, mas não contam.
   */
  async statement(storeId: string, id: string) {
    const p = await this.find(storeId, id);
    const [orders, payouts] = await Promise.all([
      this.orders.find({ storeId, partnerId: p._id }).sort({ placedAt: -1 }).limit(1000).lean(),
      this.payouts.find({ storeId, partnerId: p._id }).sort({ paidAt: -1 }).limit(1000).lean(),
    ]);
    const userIds = [...new Set(payouts.map((x) => x.userId).filter(Boolean).map(String))];
    const users = userIds.length ? await this.users.find({ _id: { $in: userIds } }).select('name').lean() : [];
    const names = new Map(users.map((u) => [String(u._id), u.name]));

    type Entry =
      | {
          kind: 'sale';
          id: string;
          at: Date;
          counts: boolean;
          order: { id: string; number: number; status: OrderStatus; customer: string; couponCode: string; totalCents: number; discountCents: number };
          amountCents: number;
          balanceCents: number;
        }
      | { kind: 'payout'; id: string; at: Date; counts: true; note: string; user: string; amountCents: number; balanceCents: number };

    const entries: Entry[] = [
      ...orders.map((o) => ({
        kind: 'sale' as const,
        id: String(o._id),
        // A comissão nasce quando o pedido é pago.
        at: o.payment.paidAt ?? o.placedAt,
        counts: SOLD.includes(o.status as OrderStatus),
        order: {
          id: String(o._id),
          number: o.number,
          status: o.status as OrderStatus,
          customer: o.customer.name,
          couponCode: o.couponCode ?? '',
          totalCents: o.totalCents,
          discountCents: o.discountCents,
        },
        amountCents: o.partnerCommissionCents ?? 0,
        balanceCents: 0,
      })),
      ...payouts.map((x) => ({
        kind: 'payout' as const,
        id: String(x._id),
        at: x.paidAt,
        counts: true as const,
        note: x.note,
        user: x.userId ? (names.get(String(x.userId)) ?? '') : '',
        amountCents: x.amountCents,
        balanceCents: 0,
      })),
    ];
    // Saldo corrido, do mais antigo ao mais novo.
    entries.sort((a, b) => a.at.getTime() - b.at.getTime());
    let balance = 0;
    for (const e of entries) {
      if (e.counts) balance += e.kind === 'sale' ? e.amountCents : -e.amountCents;
      e.balanceCents = balance;
    }
    return { balanceCents: balance, entries: entries.reverse() };
  }

  async create(storeId: string, raw: PartnerInput) {
    const dto = validate(partnerSchema, raw);
    const [p] = await this.partners.create([{ ...dto, storeId: oid(storeId) }]);
    return this.toRow(p!.toObject() as Partner);
  }

  async update(storeId: string, id: string, patch: UpdatePartnerDto) {
    const p = await this.partners.findOneAndUpdate({ storeId, _id: id }, { $set: patch }, { returnDocument: 'after' }).lean();
    if (!p) throw notFound('Parceiro não encontrado.');
    return this.get(storeId, id);
  }

  /** Só some quem não tem cupom, venda nem repasse; com histórico, encerre a parceria. */
  async remove(storeId: string, id: string) {
    const p = await this.find(storeId, id);
    const [coupon, order, payout] = await Promise.all([
      this.coupons.exists({ storeId, partnerId: p._id }),
      this.orders.exists({ storeId, partnerId: p._id }),
      this.payouts.exists({ storeId, partnerId: p._id }),
    ]);
    if (coupon || order || payout) {
      throw conflict(
        'PARTNER_IN_USE',
        'Este parceiro tem cupons ou histórico de vendas. Encerre a parceria em vez de excluir.',
      );
    }
    await this.partners.deleteOne({ storeId, _id: p._id });
  }

  /** Registra um pagamento de comissão, sem passar do saldo a pagar. */
  async addPayout(storeId: string, id: string, raw: PayoutInput, userId: string | null) {
    const dto = validate(payoutSchema, raw);
    const p = await this.find(storeId, id);
    const { balanceCents } = await this.statement(storeId, id);
    if (dto.amountCents > balanceCents) {
      throw unprocessable(`O repasse passa do saldo a pagar (${formatBRL(Math.max(0, balanceCents))}).`, {
        amountCents: 'Maior que o saldo.',
      });
    }
    await this.payouts.create([
      {
        storeId: oid(storeId),
        partnerId: p._id,
        amountCents: dto.amountCents,
        paidAt: dto.paidAt ?? new Date(),
        note: dto.note,
        userId: userId ? oid(userId) : null,
      },
    ]);
    return this.get(storeId, id);
  }

  /** Desfaz um repasse lançado errado. */
  async removePayout(storeId: string, id: string, payoutId: string) {
    const p = await this.find(storeId, id);
    const res = await this.payouts.deleteOne({ storeId, partnerId: p._id, _id: payoutId });
    if (res.deletedCount !== 1) throw notFound('Repasse não encontrado.');
  }


  private async find(storeId: string, id: string) {
    const p = await this.partners.findOne({ storeId, _id: id }).lean();
    if (!p) throw notFound('Parceiro não encontrado.');
    return p as Partner;
  }

  private async salesBy(storeId: string, partnerId?: unknown) {
    const rows = await this.orders.aggregate<{ _id: unknown } & Stats>([
      { $match: { storeId: oid(storeId), partnerId: partnerId ?? { $ne: null }, status: { $in: SOLD } } },
      {
        $group: {
          _id: '$partnerId',
          orders: { $sum: 1 },
          revenueCents: { $sum: '$totalCents' },
          discountCents: { $sum: '$discountCents' },
          commissionCents: { $sum: '$partnerCommissionCents' },
        },
      },
    ]);
    return new Map(rows.map((r) => [String(r._id), r]));
  }

  private async paidBy(storeId: string, partnerId?: unknown) {
    const rows = await this.payouts.aggregate<{ _id: unknown; paid: number }>([
      { $match: { storeId: oid(storeId), ...(partnerId ? { partnerId } : {}) } },
      { $group: { _id: '$partnerId', paid: { $sum: '$amountCents' } } },
    ]);
    return new Map(rows.map((r) => [String(r._id), r.paid]));
  }

  private toRow(p: Partner, s: Stats = emptyStats, paidCents = 0) {
    return {
      id: String(p._id),
      name: p.name,
      kind: p.kind,
      contactName: p.contactName,
      email: p.email,
      phone: p.phone,
      document: p.document,
      pixKey: p.pixKey,
      commissionBps: p.commissionBps,
      notes: p.notes,
      active: p.active,
      createdAt: p.createdAt,
      stats: { orders: s.orders, revenueCents: s.revenueCents, discountCents: s.discountCents, commissionCents: s.commissionCents },
      paidCents,
      balanceCents: s.commissionCents - paidCents,
    };
  }
}

@Controller('partners')
export class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  list(@CurrentUser() user: AuthUser) {
    return this.partners.list(user.storeId);
  }

  @Get(':id')
  @Can(StorePolicy, 'operate')
  get(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    return this.partners.get(user.storeId, id);
  }

  @Get(':id/statement')
  @Can(StorePolicy, 'operate')
  statement(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    return this.partners.statement(user.storeId, id);
  }

  @Post()
  @Can(StorePolicy, 'operate')
  create(@CurrentUser() user: AuthUser, @Body({ schema: partnerSchema }) dto: PartnerInput) {
    return this.partners.create(user.storeId, dto);
  }

  @Patch(':id')
  @Can(StorePolicy, 'operate')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: objectId }) id: string,
    @Body({ schema: updatePartnerSchema }) dto: UpdatePartnerDto,
  ) {
    return this.partners.update(user.storeId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @Can(StorePolicy, 'operate')
  async remove(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    await this.partners.remove(user.storeId, id);
  }

  /** Repasses mexem em dinheiro: só a dona registra ou desfaz. */
  @Post(':id/payouts')
  @Can(StorePolicy, 'manage')
  addPayout(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: objectId }) id: string,
    @Body({ schema: payoutSchema }) dto: PayoutInput,
  ) {
    return this.partners.addPayout(user.storeId, id, dto, user.id);
  }

  @Delete(':id/payouts/:payoutId')
  @HttpCode(204)
  @Can(StorePolicy, 'manage')
  async removePayout(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: objectId }) id: string,
    @Param('payoutId', { schema: objectId }) payoutId: string,
  ) {
    await this.partners.removePayout(user.storeId, id, payoutId);
  }
}
