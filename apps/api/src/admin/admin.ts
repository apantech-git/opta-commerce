import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, Types } from 'mongoose';
import { z } from 'zod';
import { PRODUCT_MODEL, type Product } from '../catalog/catalog.schemas.js';
import type { AuthUser } from '../common/auth-user.js';
import { conflict, notFound } from '../common/errors.js';
import { PlatformPolicy } from '../common/platform.policy.js';
import { escapeRegex, objectId, oid, type Page } from '../common/schemas.js';
import { SOLD, TZ } from '../finance/finance.js';
import {
  type PaymentsState,
  paymentsState,
  profileMissing,
  setupSteps,
} from '../notifications/notifications.js';
import { CUSTOMER_MODEL, type Customer, ORDER_MODEL, type Order } from '../orders/orders.schemas.js';
import { MEMBERSHIP_MODEL, type Membership } from '../stores/membership.schema.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';
import { USER_MODEL, type User } from '../users/user.schema.js';

/**
 * Administração da plataforma (equipe da Opta): todas as lojas parceiras,
 * com vendas, comissão, configuração e o que pede atenção.
 *
 * Os dados de loja ficam em coleções com a trava de isolamento (tenantPlugin).
 * Aqui as consultas filtram, de forma explícita, por todas as lojas
 * (`storeId: { $in: ids }`): a trava continua valendo e a leitura entre lojas
 * fica visível no código. Só rotas com PlatformPolicy chegam aqui.
 */

const DAY = 86_400_000;
/** Pedido pago há mais tempo que isso sem sair para entrega pede atenção. */
const SHIP_LATE_DAYS = 3;
/** Conta no Asaas em análise há mais tempo que isso pede atenção. */
const REVIEW_LATE_DAYS = 7;
/** Loja criada há mais tempo que isso sem terminar a configuração (e sem vender) pede atenção. */
const SETUP_STALE_DAYS = 7;

export type StoreRow = {
  id: string;
  name: string;
  slug: string;
  status: 'live' | 'suspended';
  createdAt: Date;
  owner: { name: string; email: string } | null;
  members: number;
  payments: PaymentsState;
  setup: { done: number; total: number };
  products: number;
  customers: number;
  accounts: number;
  orders30: number;
  gmv30Cents: number;
  fee30Cents: number;
  ordersCount: number;
  gmvCents: number;
  feeCents: number;
  lastOrderAt: Date | null;
  toShip: number;
  oldestToShipAt: Date | null;
  /** Assuntos que pedem atenção (mesma regra da visão geral). */
  attention: Attention[];
};

export type AttentionKind = 'suspended' | 'payments-rejected' | 'ship-late' | 'payments-review' | 'setup-stale';
export type Attention = { kind: AttentionKind; title: string; body: string };

/** Ordem de gravidade na lista "Pedem atenção". */
const SEVERITY: AttentionKind[] = ['suspended', 'payments-rejected', 'ship-late', 'payments-review', 'setup-stale'];

const STATUS_FILTERS = ['all', 'live', 'suspended', 'attention', 'setup', 'selling'] as const;
const SORTS = ['recent', 'gmv', 'orders', 'name', 'setup'] as const;

export const storesQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  status: z.enum(STATUS_FILTERS).default('all'),
  sort: z.enum(SORTS).default('recent'),
});
export type StoresQuery = z.infer<typeof storesQuery>;

export const suspendSchema = z.object({
  reason: z.string().trim().min(5, 'Escreva o motivo (aparece para a loja).').max(300),
});

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const daysSince = (d: Date, now: number) => Math.floor((now - d.getTime()) / DAY);

/** Início da janela de 30 dias: hoje e os 29 dias anteriores, desde a meia-noite (o gráfico e as somas usam a mesma). */
function windowStart(now: number) {
  const from = new Date(now - 29 * DAY);
  from.setHours(0, 0, 0, 0);
  return from;
}

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    @InjectModel(MEMBERSHIP_MODEL) private readonly memberships: Model<Membership>,
    @InjectModel(PRODUCT_MODEL) private readonly products: Model<Product>,
    @InjectModel(CUSTOMER_MODEL) private readonly customers: Model<Customer>,
    @InjectModel(ORDER_MODEL) private readonly orders: Model<Order>,
  ) {}

  /**
   * Uma linha por loja, com os números já somados. Monta tudo em memória: são
   * poucas consultas agrupadas por loja, o que serve bem enquanto a plataforma
   * tiver centenas de lojas. Com milhares, vale guardar um resumo por loja.
   */
  async rows(now = Date.now()): Promise<StoreRow[]> {
    const stores = await this.stores.find().sort({ createdAt: -1 }).lean();
    if (!stores.length) return [];
    const ids = stores.map((s) => s._id);
    const inStores = { storeId: { $in: ids } };
    const since30 = windowStart(now);
    const isSold = { $in: ['$status', SOLD] };
    const recent = { $gte: ['$placedAt', since30] };
    const sumIf = (field: unknown, when: unknown) => ({ $sum: { $cond: [when, field, 0] } });

    const [products, customers, members, owners, orders] = await Promise.all([
      this.products.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { ...inStores, status: 'active' } },
        { $group: { _id: '$storeId', n: { $sum: 1 } } },
      ]),
      this.customers.aggregate<{ _id: Types.ObjectId; n: number; accounts: number }>([
        { $match: inStores },
        {
          $group: {
            _id: '$storeId',
            n: { $sum: 1 },
            accounts: sumIf(1, { $eq: [{ $type: '$accountCreatedAt' }, 'date'] }),
          },
        },
      ]),
      this.memberships.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: inStores },
        { $group: { _id: '$storeId', n: { $sum: 1 } } },
      ]),
      this.memberships.find({ ...inStores, role: 'owner' }).sort({ createdAt: 1 }).lean(),
      this.orders.aggregate<{
        _id: Types.ObjectId;
        orders30: number;
        gmv30: number;
        fee30: number;
        orders: number;
        gmv: number;
        fee: number;
        last: Date | null;
        toShip: number;
        oldestToShip: Date | null;
      }>([
        { $match: inStores },
        {
          $group: {
            _id: '$storeId',
            orders30: sumIf(1, { $and: [isSold, recent] }),
            gmv30: sumIf('$totalCents', { $and: [isSold, recent] }),
            fee30: sumIf('$platformFeeCents', { $and: [isSold, recent] }),
            orders: sumIf(1, isSold),
            gmv: sumIf('$totalCents', isSold),
            fee: sumIf('$platformFeeCents', isSold),
            last: { $max: { $cond: [isSold, '$placedAt', null] } },
            toShip: sumIf(1, { $in: ['$status', ['paid', 'preparing']] }),
            oldestToShip: { $min: { $cond: [{ $in: ['$status', ['paid', 'preparing']] }, '$placedAt', null] } },
          },
        },
      ]),
    ]);

    const ownerUsers = await this.users
      .find({ _id: { $in: owners.map((o) => o.userId) } })
      .select('name email')
      .lean();
    const userById = new Map(ownerUsers.map((u) => [String(u._id), u]));
    const ownerOf = new Map<string, { name: string; email: string }>();
    for (const o of owners) {
      const u = userById.get(String(o.userId));
      if (u && !ownerOf.has(String(o.storeId))) ownerOf.set(String(o.storeId), { name: u.name, email: u.email });
    }
    const by = <T extends { _id: Types.ObjectId }>(list: T[]) => new Map(list.map((x) => [String(x._id), x]));
    const productsOf = by(products);
    const customersOf = by(customers);
    const membersOf = by(members);
    const ordersOf = by(orders);

    return stores.map((s) => {
      const id = String(s._id);
      const o = ordersOf.get(id);
      const active = productsOf.get(id)?.n ?? 0;
      const steps = setupSteps(s, active);
      const row: StoreRow = {
        id,
        name: s.name,
        slug: s.slug,
        status: s.status === 'suspended' ? 'suspended' : 'live',
        createdAt: s.createdAt,
        owner: ownerOf.get(id) ?? null,
        members: membersOf.get(id)?.n ?? 0,
        payments: paymentsState(s),
        setup: { done: steps.filter((x) => x.done).length, total: steps.length },
        products: active,
        customers: customersOf.get(id)?.n ?? 0,
        accounts: customersOf.get(id)?.accounts ?? 0,
        orders30: o?.orders30 ?? 0,
        gmv30Cents: o?.gmv30 ?? 0,
        fee30Cents: o?.fee30 ?? 0,
        ordersCount: o?.orders ?? 0,
        gmvCents: o?.gmv ?? 0,
        feeCents: o?.fee ?? 0,
        lastOrderAt: o?.last ?? null,
        toShip: o?.toShip ?? 0,
        oldestToShipAt: o?.oldestToShip ?? null,
        attention: [],
      };
      row.attention = attentionOf(s, row, now);
      return row;
    });
  }

  async overview() {
    const now = Date.now();
    const rows = await this.rows(now);
    const sum = (pick: (r: StoreRow) => number) => rows.reduce((t, r) => t + pick(r), 0);
    const ids = rows.map((r) => oid(r.id));

    // Vendas por dia nos últimos 30 dias (e o total dos 30 anteriores, para comparar).
    const today = new Date(now);
    const from = windowStart(now);
    const prevFrom = new Date(from.getTime() - 30 * DAY);
    const [daily, prev] = ids.length
      ? await Promise.all([
          this.orders.aggregate<{ _id: string; cents: number; orders: number; fee: number }>([
            { $match: { storeId: { $in: ids }, status: { $in: SOLD }, placedAt: { $gte: from } } },
            {
              $group: {
                _id: { $dateToString: { format: '%Y-%m-%d', date: '$placedAt', timezone: TZ } },
                cents: { $sum: '$totalCents' },
                orders: { $sum: 1 },
                fee: { $sum: '$platformFeeCents' },
              },
            },
          ]),
          this.orders.aggregate<{ cents: number; orders: number; fee: number }>([
            { $match: { storeId: { $in: ids }, status: { $in: SOLD }, placedAt: { $gte: prevFrom, $lt: from } } },
            { $group: { _id: null, cents: { $sum: '$totalCents' }, orders: { $sum: 1 }, fee: { $sum: '$platformFeeCents' } } },
          ]),
        ])
      : [[], []];
    const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
    const byDay = new Map(daily.map((d) => [d._id, d]));
    const days = Array.from({ length: 30 }, (_, i) => {
      const date = dayKey.format(new Date(today.getTime() - (29 - i) * DAY));
      const d = byDay.get(date);
      return { date, cents: d?.cents ?? 0, orders: d?.orders ?? 0, feeCents: d?.fee ?? 0 };
    });
    // Mesma janela das linhas por loja: as somas batem com "Mais vendem".
    const last30 = days.reduce((t, d) => ({ cents: t.cents + d.cents, orders: t.orders + d.orders, fee: t.fee + d.feeCents }), {
      cents: 0,
      orders: 0,
      fee: 0,
    });

    const attention = rows
      .flatMap((r) => r.attention.map((a) => ({ ...a, store: { id: r.id, name: r.name, slug: r.slug } })))
      .sort((a, b) => SEVERITY.indexOf(a.kind) - SEVERITY.indexOf(b.kind));

    return {
      stores: {
        total: rows.length,
        live: rows.filter((r) => r.status === 'live').length,
        suspended: rows.filter((r) => r.status === 'suspended').length,
        new30: rows.filter((r) => now - r.createdAt.getTime() < 30 * DAY).length,
        paymentsApproved: rows.filter((r) => r.payments === 'approved').length,
        setupDone: rows.filter((r) => r.setup.done === r.setup.total).length,
        selling: rows.filter((r) => r.orders30 > 0).length,
      },
      sales: {
        gmv30Cents: last30.cents,
        fee30Cents: last30.fee,
        orders30: last30.orders,
        prevGmv30Cents: prev[0]?.cents ?? 0,
        prevFee30Cents: prev[0]?.fee ?? 0,
        prevOrders30: prev[0]?.orders ?? 0,
        gmvCents: sum((r) => r.gmvCents),
        feeCents: sum((r) => r.feeCents),
        ordersCount: sum((r) => r.ordersCount),
        toShip: sum((r) => r.toShip),
      },
      customers: { total: sum((r) => r.customers), accounts: sum((r) => r.accounts) },
      days,
      attention,
      top: [...rows]
        .filter((r) => r.gmv30Cents > 0)
        .sort((a, b) => b.gmv30Cents - a.gmv30Cents)
        .slice(0, 5)
        .map(({ id, name, slug, gmv30Cents, fee30Cents, orders30 }) => ({ id, name, slug, gmv30Cents, fee30Cents, orders30 })),
      newest: rows.slice(0, 5).map(({ id, name, slug, createdAt, owner, setup, payments }) => ({
        id,
        name,
        slug,
        createdAt,
        owner,
        setup,
        payments,
      })),
    };
  }

  async list(q: StoresQuery): Promise<Page<StoreRow>> {
    let rows = await this.rows();
    if (q.search) {
      const re = new RegExp(escapeRegex(q.search), 'i');
      const digits = q.search.replace(/\D/g, '');
      const docs = digits.length >= 3 ? await this.storesWithDocument(digits) : new Set<string>();
      rows = rows.filter(
        (r) => re.test(r.name) || re.test(r.slug) || (r.owner && (re.test(r.owner.name) || re.test(r.owner.email))) || docs.has(r.id),
      );
    }
    const filters: Record<StoresQuery['status'], (r: StoreRow) => boolean> = {
      all: () => true,
      live: (r) => r.status === 'live',
      suspended: (r) => r.status === 'suspended',
      attention: (r) => r.attention.length > 0,
      setup: (r) => r.setup.done < r.setup.total,
      selling: (r) => r.orders30 > 0,
    };
    rows = rows.filter(filters[q.status]);
    const sorts: Record<StoresQuery['sort'], (a: StoreRow, b: StoreRow) => number> = {
      recent: (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
      gmv: (a, b) => b.gmv30Cents - a.gmv30Cents || b.gmvCents - a.gmvCents,
      orders: (a, b) => b.orders30 - a.orders30 || b.ordersCount - a.ordersCount,
      name: (a, b) => a.name.localeCompare(b.name, 'pt-BR'),
      setup: (a, b) => a.setup.done - b.setup.done || a.createdAt.getTime() - b.createdAt.getTime(),
    };
    rows.sort(sorts[q.sort]);
    const start = (q.page - 1) * q.limit;
    return { items: rows.slice(start, start + q.limit), total: rows.length, page: q.page, limit: q.limit };
  }

  private async storesWithDocument(digits: string) {
    const found = await this.stores.find({ document: { $regex: escapeRegex(digits) } }).select('_id').lean();
    return new Set(found.map((s) => String(s._id)));
  }

  async detail(id: string) {
    const store = await this.stores.findById(id).lean();
    if (!store) throw notFound('Loja não encontrada.');
    const storeId = store._id;
    const row = (await this.rows()).find((r) => r.id === id)!;
    const yearFrom = new Date();
    yearFrom.setMonth(yearFrom.getMonth() - 11, 1);
    yearFrom.setHours(0, 0, 0, 0);

    const [team, monthly, recent] = await Promise.all([
      this.memberships.find({ storeId }).sort({ createdAt: 1 }).lean(),
      this.orders.aggregate<{ _id: string; cents: number; orders: number; fee: number }>([
        { $match: { storeId, status: { $in: SOLD }, placedAt: { $gte: yearFrom } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$placedAt', timezone: TZ } },
            cents: { $sum: '$totalCents' },
            orders: { $sum: 1 },
            fee: { $sum: '$platformFeeCents' },
          },
        },
      ]),
      this.orders
        .find({ storeId })
        .sort({ placedAt: -1 })
        .limit(8)
        .select('number status totalCents platformFeeCents placedAt payment.method payment.installments customer.name')
        .lean(),
    ]);
    const people = await this.users
      .find({ _id: { $in: team.map((m) => m.userId) } })
      .select('name email')
      .lean();
    const personOf = new Map(people.map((u) => [String(u._id), u]));
    const byMonth = new Map(monthly.map((m) => [m._id, m]));
    const months = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(yearFrom);
      d.setMonth(d.getMonth() + i);
      const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const m = byMonth.get(month);
      return { month, cents: m?.cents ?? 0, orders: m?.orders ?? 0, feeCents: m?.fee ?? 0 };
    });
    const pay = store.payments;

    return {
      store: {
        id,
        name: store.name,
        slug: store.slug,
        previousSlugs: store.previousSlugs ?? [],
        status: row.status,
        createdAt: store.createdAt,
        legalName: store.legalName ?? '',
        documentType: store.documentType ?? null,
        document: store.document ?? '',
        email: store.email ?? '',
        phone: store.phone ?? '',
        whatsapp: store.whatsapp ?? '',
        address: store.address ?? null,
        template: store.appearance?.template ?? null,
        suspension: store.suspension ?? null,
      },
      team: team.map((m) => ({
        userId: String(m.userId),
        name: personOf.get(String(m.userId))?.name ?? '',
        email: personOf.get(String(m.userId))?.email ?? '',
        role: m.role,
        since: m.createdAt,
      })),
      setup: setupSteps(store, row.products),
      profileMissing: profileMissing(store),
      // Sem a chave de API (fica só criptografada no banco) e sem o walletId.
      payments: {
        state: row.payments,
        accountId: pay?.accountId ?? null,
        status: pay?.status ?? null,
        activatedAt: pay?.activatedAt ?? null,
        checkedAt: pay?.checkedAt ?? null,
      },
      metrics: row,
      months,
      recentOrders: recent.map((o) => ({
        id: String(o._id),
        number: o.number,
        status: o.status,
        totalCents: o.totalCents,
        platformFeeCents: o.platformFeeCents,
        placedAt: o.placedAt,
        payment: { method: o.payment.method, installments: o.payment.installments },
        customerName: o.customer.name,
      })),
    };
  }

  /** Tira a loja do ar (loja virtual e checkout respondem "não encontrada"); a equipe ainda entra no painel. */
  async suspend(id: string, reason: string, by: AuthUser) {
    const store = await this.stores.findById(id).select('status').lean();
    if (!store) throw notFound('Loja não encontrada.');
    if (store.status === 'suspended') throw conflict('ALREADY_SUSPENDED', 'Essa loja já está suspensa.');
    await this.stores.updateOne(
      { _id: id },
      { $set: { status: 'suspended', suspension: { at: new Date(), reason, by: by.email } } },
    );
    return this.detail(id);
  }

  async reactivate(id: string) {
    const store = await this.stores.findById(id).select('status').lean();
    if (!store) throw notFound('Loja não encontrada.');
    if (store.status !== 'suspended') throw conflict('NOT_SUSPENDED', 'Essa loja não está suspensa.');
    await this.stores.updateOne({ _id: id }, { $set: { status: 'active', 'suspension.reactivatedAt': new Date() } });
    return this.detail(id);
  }
}

/** O que pede atenção da Opta numa loja, do mais grave ao mais leve. */
function attentionOf(store: Store, row: StoreRow, now: number): Attention[] {
  const out: Attention[] = [];
  if (row.status === 'suspended') {
    out.push({
      kind: 'suspended',
      title: 'Loja suspensa',
      body: store.suspension?.reason ? `Motivo: ${store.suspension.reason}` : 'Fora do ar até ser reativada.',
    });
  }
  if (row.payments === 'rejected') {
    out.push({
      kind: 'payments-rejected',
      title: 'Conta do Asaas recusada',
      body: 'A loja não vende pelo site até corrigir o que o Asaas recusou.',
    });
  }
  if (row.oldestToShipAt && daysSince(row.oldestToShipAt, now) >= SHIP_LATE_DAYS) {
    out.push({
      kind: 'ship-late',
      title: 'Pedidos parados',
      body: `${plural(row.toShip, 'pedido pago', 'pedidos pagos')} sem envio, o mais antigo há ${plural(daysSince(row.oldestToShipAt, now), 'dia', 'dias')}.`,
    });
  }
  const activatedAt = store.payments?.activatedAt;
  if (row.payments === 'review' && activatedAt && daysSince(activatedAt, now) >= REVIEW_LATE_DAYS) {
    out.push({
      kind: 'payments-review',
      title: 'Conta do Asaas em análise',
      body: `Aguardando aprovação há ${plural(daysSince(activatedAt, now), 'dia', 'dias')}.`,
    });
  }
  if (row.setup.done < row.setup.total && row.ordersCount === 0 && daysSince(row.createdAt, now) >= SETUP_STALE_DAYS) {
    out.push({
      kind: 'setup-stale',
      title: 'Configuração parada',
      body: `${row.setup.done} de ${row.setup.total} passos feitos, loja criada há ${plural(daysSince(row.createdAt, now), 'dia', 'dias')}.`,
    });
  }
  return out;
}

@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  @Can(PlatformPolicy, 'admin')
  overview() {
    return this.admin.overview();
  }

  @Get('stores')
  @Can(PlatformPolicy, 'admin')
  list(@Query({ schema: storesQuery }) q: StoresQuery) {
    return this.admin.list(q);
  }

  @Get('stores/:id')
  @Can(PlatformPolicy, 'admin')
  detail(@Param('id', { schema: objectId }) id: string) {
    return this.admin.detail(id);
  }

  @Post('stores/:id/suspend')
  @HttpCode(200)
  @Can(PlatformPolicy, 'admin')
  suspend(
    @Param('id', { schema: objectId }) id: string,
    @Body({ schema: suspendSchema }) dto: z.infer<typeof suspendSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.admin.suspend(id, dto.reason, user);
  }

  @Post('stores/:id/reactivate')
  @HttpCode(200)
  @Can(PlatformPolicy, 'admin')
  reactivate(@Param('id', { schema: objectId }) id: string) {
    return this.admin.reactivate(id);
  }
}
