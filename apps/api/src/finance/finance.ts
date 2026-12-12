import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, PipelineStage } from 'mongoose';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { oid } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import { ORDER_MODEL, type Order, type OrderStatus } from '../orders/orders.schemas.js';

/**
 * Financeiro da loja, mês a mês. Tudo conta pela data do pedido, no fuso de
 * São Paulo. "Venda" é pedido pago e adiante, sem cancelados; o líquido
 * desconta a comissão da Opta e a dos parceiros (as taxas do meio de pagamento
 * ainda não são gravadas no pedido).
 */
export const SOLD: OrderStatus[] = ['paid', 'preparing', 'shipped', 'delivered'];
export const TZ = 'America/Sao_Paulo';

const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use o mês no formato AAAA-MM.')
  .optional();

export const overviewQuery = z.object({ month });
export type OverviewQuery = z.infer<typeof overviewQuery>;

export const salesQuery = z.object({
  month,
  /** Vendas (padrão), cancelados ou aguardando pagamento. */
  status: z.enum(['sold', 'canceled', 'pending']).default('sold'),
  method: z.enum(['pix', 'card']).optional(),
  sort: z.enum(['recent', 'oldest', 'highest']).default('recent'),
  page: z.coerce.number().int().min(1).default(1),
  /** Até 100 por página; `all` traz o mês inteiro (para a planilha). */
  limit: z.coerce.number().int().min(1).max(100).default(25),
  all: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default(false),
});
export type SalesQuery = z.infer<typeof salesQuery>;

/** Mês atual em São Paulo (sem horário de verão desde 2019: sempre −03:00). */
export function currentMonth(now = new Date()): string {
  const sp = new Date(now.getTime() - 3 * 3600_000);
  return `${sp.getUTCFullYear()}-${String(sp.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Soma `delta` meses a "AAAA-MM". */
export function shiftMonth(m: string, delta: number): string {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Início e fim (exclusivo) do mês em São Paulo. */
export function monthRange(m: string): { from: Date; to: Date } {
  return { from: new Date(`${m}-01T00:00:00-03:00`), to: new Date(`${shiftMonth(m, 1)}-01T00:00:00-03:00`) };
}

type Totals = {
  orders: number;
  grossCents: number;
  productsCents: number;
  shippingCents: number;
  discountCents: number;
  platformFeeCents: number;
  partnerCommissionCents: number;
  netCents: number;
  avgTicketCents: number;
  items: number;
  customers: number;
  couponOrders: number;
  pix: { orders: number; cents: number };
  card: { orders: number; cents: number };
  canceled: { orders: number; cents: number };
  pending: { orders: number; cents: number };
};

const sum = (field: unknown, when?: unknown) => ({ $sum: when ? { $cond: [when, field, 0] } : field });

@Injectable()
export class FinanceService {
  constructor(@InjectModel(ORDER_MODEL) private readonly orders: Model<Order>) {}

  async overview(storeId: string, q: OverviewQuery, now = new Date()) {
    const m = q.month ?? currentMonth(now);
    const { from, to } = monthRange(m);
    const prev = monthRange(shiftMonth(m, -1));
    // Mês em andamento: compara com os mesmos dias do mês anterior, não com ele inteiro.
    const partial = now >= from && now < to;
    const prevTo = partial ? new Date(Math.min(prev.to.getTime(), prev.from.getTime() + (now.getTime() - from.getTime()))) : prev.to;
    const yearFrom = monthRange(shiftMonth(m, -11)).from;
    const store = oid(storeId);
    const sold = { storeId: store, status: { $in: SOLD } };

    const [current, previous, daily, months, weekdays, products, installments] = await Promise.all([
      this.totals(storeId, from, to),
      this.totals(storeId, prev.from, prevTo),
      this.orders.aggregate<{ _id: string; orders: number; cents: number; pix: number; card: number }>([
        { $match: { ...sold, placedAt: { $gte: from, $lt: to } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$placedAt', timezone: TZ } },
            orders: { $sum: 1 },
            cents: sum('$totalCents'),
            pix: sum('$totalCents', { $eq: ['$payment.method', 'pix'] }),
            card: sum('$totalCents', { $eq: ['$payment.method', 'card'] }),
          },
        },
      ]),
      this.orders.aggregate<{ _id: string; orders: number; cents: number; net: number }>([
        { $match: { ...sold, placedAt: { $gte: yearFrom, $lt: to } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$placedAt', timezone: TZ } },
            orders: { $sum: 1 },
            cents: sum('$totalCents'),
            net: { $sum: { $subtract: ['$totalCents', { $add: ['$platformFeeCents', { $ifNull: ['$partnerCommissionCents', 0] }] }] } },
          },
        },
      ]),
      this.orders.aggregate<{ _id: number; orders: number; cents: number }>([
        { $match: { ...sold, placedAt: { $gte: from, $lt: to } } },
        {
          $group: {
            _id: { $dayOfWeek: { date: '$placedAt', timezone: TZ } },
            orders: { $sum: 1 },
            cents: sum('$totalCents'),
          },
        },
      ]),
      this.orders.aggregate<{ _id: unknown; name: string; quantity: number; cents: number }>([
        { $match: { ...sold, placedAt: { $gte: from, $lt: to } } },
        { $unwind: '$items' },
        {
          $group: {
            _id: '$items.productId',
            name: { $first: '$items.name' },
            quantity: sum('$items.quantity'),
            cents: sum('$items.totalCents'),
          },
        },
        { $sort: { cents: -1, quantity: -1 } },
        { $limit: 6 },
      ]),
      this.orders.aggregate<{ _id: number; orders: number; cents: number }>([
        { $match: { ...sold, 'payment.method': 'card', placedAt: { $gte: from, $lt: to } } },
        { $group: { _id: '$payment.installments', orders: { $sum: 1 }, cents: sum('$totalCents') } },
        { $sort: { _id: 1 } },
      ]),
    ]);

    // Mês anterior dia a dia (inteiro), para comparar o acumulado.
    const prevDaily = await this.orders.aggregate<{ _id: string; cents: number }>([
      { $match: { ...sold, placedAt: { $gte: prev.from, $lt: prev.to } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$placedAt', timezone: TZ } },
          cents: sum('$totalCents'),
        },
      },
    ]);
    const prevMonth = shiftMonth(m, -1);
    const prevByDay = new Map(prevDaily.map((d) => [d._id, d.cents]));
    const prevLast = new Date(prev.to.getTime() - 3 * 3600_000 - 1).getUTCDate();
    const previousDays = Array.from({ length: prevLast }, (_, i) => prevByDay.get(`${prevMonth}-${String(i + 1).padStart(2, '0')}`) ?? 0);

    // Todos os dias do mês, com zero onde não houve venda (até hoje, no mês corrente).
    const byDay = new Map(daily.map((d) => [d._id, d]));
    const lastDay = new Date(to.getTime() - 3 * 3600_000 - 1).getUTCDate();
    const today = currentMonth(now) === m ? new Date(now.getTime() - 3 * 3600_000).getUTCDate() : lastDay;
    const days = Array.from({ length: lastDay }, (_, i) => {
      const date = `${m}-${String(i + 1).padStart(2, '0')}`;
      const d = byDay.get(date);
      return {
        date,
        future: i + 1 > today,
        orders: d?.orders ?? 0,
        cents: d?.cents ?? 0,
        pixCents: d?.pix ?? 0,
        cardCents: d?.card ?? 0,
      };
    });

    const byMonth = new Map(months.map((r) => [r._id, r]));
    const year = Array.from({ length: 12 }, (_, i) => {
      const key = shiftMonth(m, i - 11);
      const r = byMonth.get(key);
      return { month: key, orders: r?.orders ?? 0, cents: r?.cents ?? 0, netCents: r?.net ?? 0 };
    });

    // $dayOfWeek: 1 = domingo. A semana do painel começa na segunda.
    const byWeekday = new Map(weekdays.map((w) => [w._id, w]));
    const week = [2, 3, 4, 5, 6, 7, 1].map((d) => ({
      weekday: d - 1,
      orders: byWeekday.get(d)?.orders ?? 0,
      cents: byWeekday.get(d)?.cents ?? 0,
    }));

    return {
      month: m,
      current,
      previous,
      /** `true` quando o mês ainda está correndo e `previous` cobre só os mesmos dias. */
      partial,
      days,
      /** Faturamento de cada dia do mês anterior (centavos), do dia 1 ao último. */
      previousDays,
      year,
      week,
      topProducts: products.map((p) => ({ productId: String(p._id), name: p.name, quantity: p.quantity, cents: p.cents })),
      installments: installments.map((r) => ({ installments: r._id ?? 1, orders: r.orders, cents: r.cents })),
      /** Primeiro mês com pedido, para o seletor não oferecer meses vazios antes dele. */
      firstMonth: await this.firstMonth(storeId),
    };
  }

  async sales(storeId: string, q: SalesQuery, now = new Date()) {
    const m = q.month ?? currentMonth(now);
    const { from, to } = monthRange(m);
    const status = q.status === 'sold' ? { $in: SOLD } : q.status;
    const filter = {
      storeId: oid(storeId),
      status,
      placedAt: { $gte: from, $lt: to },
      ...(q.method ? { 'payment.method': q.method } : {}),
    };
    const sort: Record<string, 1 | -1> =
      q.sort === 'highest' ? { totalCents: -1, placedAt: -1 } : { placedAt: q.sort === 'oldest' ? 1 : -1 };
    const limit = q.all ? 5000 : q.limit;
    const skip = q.all ? 0 : (q.page - 1) * q.limit;
    const [rows, total] = await Promise.all([
      this.orders.find(filter).sort(sort).skip(skip).limit(limit).lean(),
      this.orders.countDocuments(filter),
    ]);
    return {
      items: rows.map((o) => {
        const commission = o.partnerCommissionCents ?? 0;
        return {
          id: String(o._id),
          number: o.number,
          placedAt: o.placedAt,
          paidAt: o.payment?.paidAt ?? null,
          status: o.status as OrderStatus,
          customer: o.customer?.name ?? '',
          method: o.payment?.method ?? 'pix',
          installments: o.payment?.installments ?? 1,
          items: o.items.reduce((n, i) => n + i.quantity, 0),
          subtotalCents: o.subtotalCents,
          discountCents: o.discountCents,
          shippingCents: o.shippingCents,
          totalCents: o.totalCents,
          platformFeeCents: o.platformFeeCents,
          partnerCommissionCents: commission,
          netCents: o.totalCents - o.platformFeeCents - commission,
          couponCode: o.couponCode ?? '',
        };
      }),
      total,
      page: q.all ? 1 : q.page,
      limit,
    };
  }

  private async totals(storeId: string, from: Date, to: Date): Promise<Totals> {
    const isSold = { $in: ['$status', SOLD] };
    const and = (...c: unknown[]) => ({ $and: c });
    const [r] = await this.orders.aggregate<Omit<Totals, 'netCents' | 'avgTicketCents' | 'customers' | 'pix' | 'card' | 'canceled' | 'pending'> & {
      customerIds: unknown[];
      pixOrders: number;
      pixCents: number;
      cardOrders: number;
      cardCents: number;
      canceledOrders: number;
      canceledCents: number;
      pendingOrders: number;
      pendingCents: number;
    }>([
      { $match: { storeId: oid(storeId), placedAt: { $gte: from, $lt: to } } },
      {
        $group: {
          _id: null,
          orders: sum(1, isSold),
          grossCents: sum('$totalCents', isSold),
          productsCents: sum('$subtotalCents', isSold),
          shippingCents: sum('$shippingCents', isSold),
          discountCents: sum('$discountCents', isSold),
          platformFeeCents: sum('$platformFeeCents', isSold),
          partnerCommissionCents: sum({ $ifNull: ['$partnerCommissionCents', 0] }, isSold),
          items: sum({ $sum: '$items.quantity' }, isSold),
          couponOrders: sum(1, and(isSold, { $gt: [{ $ifNull: ['$couponId', null] }, null] })),
          customerIds: { $addToSet: { $cond: [isSold, '$customerId', '$$REMOVE'] } },
          pixOrders: sum(1, and(isSold, { $eq: ['$payment.method', 'pix'] })),
          pixCents: sum('$totalCents', and(isSold, { $eq: ['$payment.method', 'pix'] })),
          cardOrders: sum(1, and(isSold, { $eq: ['$payment.method', 'card'] })),
          cardCents: sum('$totalCents', and(isSold, { $eq: ['$payment.method', 'card'] })),
          canceledOrders: sum(1, { $eq: ['$status', 'canceled'] }),
          canceledCents: sum('$totalCents', { $eq: ['$status', 'canceled'] }),
          pendingOrders: sum(1, { $eq: ['$status', 'pending'] }),
          pendingCents: sum('$totalCents', { $eq: ['$status', 'pending'] }),
        },
      },
    ] as PipelineStage[]);
    const orders = r?.orders ?? 0;
    const gross = r?.grossCents ?? 0;
    const platform = r?.platformFeeCents ?? 0;
    const partner = r?.partnerCommissionCents ?? 0;
    return {
      orders,
      grossCents: gross,
      productsCents: r?.productsCents ?? 0,
      shippingCents: r?.shippingCents ?? 0,
      discountCents: r?.discountCents ?? 0,
      platformFeeCents: platform,
      partnerCommissionCents: partner,
      netCents: gross - platform - partner,
      avgTicketCents: orders ? Math.round(gross / orders) : 0,
      items: r?.items ?? 0,
      customers: r?.customerIds.length ?? 0,
      couponOrders: r?.couponOrders ?? 0,
      pix: { orders: r?.pixOrders ?? 0, cents: r?.pixCents ?? 0 },
      card: { orders: r?.cardOrders ?? 0, cents: r?.cardCents ?? 0 },
      canceled: { orders: r?.canceledOrders ?? 0, cents: r?.canceledCents ?? 0 },
      pending: { orders: r?.pendingOrders ?? 0, cents: r?.pendingCents ?? 0 },
    };
  }

  private async firstMonth(storeId: string): Promise<string | null> {
    const first = await this.orders.findOne({ storeId }).sort({ placedAt: 1 }).select('placedAt').lean();
    return first ? currentMonth(first.placedAt) : null;
  }
}

/** Financeiro: só o dono da loja vê (regra do `StorePolicy.manage`). */
@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get()
  @Can(StorePolicy, 'manage')
  overview(@CurrentUser() user: AuthUser, @Query({ schema: overviewQuery }) q: OverviewQuery) {
    return this.finance.overview(user.storeId, q);
  }

  @Get('sales')
  @Can(StorePolicy, 'manage')
  sales(@CurrentUser() user: AuthUser, @Query({ schema: salesQuery }) q: SalesQuery) {
    return this.finance.sales(user.storeId, q);
  }
}
