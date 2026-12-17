import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Controller, Get, Injectable, Param, Query } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { notFound } from '../common/errors.js';
import { escapeRegex, objectId, oid, type Page, pageQuery } from '../common/schemas.js';
import { StorePolicy } from '../common/store.policy.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { CUSTOMER_MODEL, type Customer, ORDER_MODEL, type Order } from './orders.schemas.js';
import { toOrderRow } from './orders.service.js';

const listCustomersQuery = pageQuery.extend({
  search: z.string().trim().max(100).optional(),
  sort: z.enum(['recent', 'spent', 'orders', 'name', 'signup']).default('recent'),
  /** Com conta na loja, só compras sem conta, ou todos. */
  account: z.enum(['all', 'yes', 'no']).default('all'),
});
type ListCustomersQuery = z.infer<typeof listCustomersQuery>;

const SORTS: Record<ListCustomersQuery['sort'], Record<string, 1 | -1>> = {
  recent: { lastOrderAt: -1, _id: -1 },
  spent: { totalSpentCents: -1, _id: -1 },
  orders: { ordersCount: -1, totalSpentCents: -1, _id: -1 },
  name: { name: 1, _id: 1 },
  signup: { accountCreatedAt: -1, _id: -1 },
};

/** Como o cliente entra na loja: e-mail e senha, Google, Facebook (vazio: sem conta). */
function accountOf(c: Customer) {
  if (!c.accountCreatedAt) return null;
  return {
    createdAt: c.accountCreatedAt,
    providers: [...(c.passwordHash ? ['email'] : []), ...(c.googleId ? ['google'] : []), ...(c.facebookId ? ['facebook'] : [])],
    termsAcceptedAt: c.termsAcceptedAt ?? null,
    termsVersion: c.termsVersion ?? null,
    lastLoginAt: c.lastLoginAt ?? null,
  };
}

function toCustomerRow(c: Customer) {
  return {
    id: String(c._id),
    name: c.name,
    email: c.email,
    phone: c.phone ?? '',
    city: c.address ? `${c.address.city}/${c.address.state}` : '',
    ordersCount: c.ordersCount,
    totalSpentCents: c.totalSpentCents,
    firstOrderAt: c.firstOrderAt ?? null,
    lastOrderAt: c.lastOrderAt ?? null,
    account: accountOf(c),
  };
}

@Injectable()
export class CustomersService {
  constructor(
    @InjectModel(CUSTOMER_MODEL) private readonly customers: Model<Customer>,
    @InjectModel(ORDER_MODEL) private readonly orders: Model<Order>,
    private readonly uploads: UploadsService,
  ) {}

  async list(storeId: string, q: ListCustomersQuery): Promise<Page<ReturnType<typeof toCustomerRow>>> {
    const filter: Record<string, unknown> = { storeId };
    if (q.account === 'yes') filter.accountCreatedAt = { $exists: true };
    if (q.account === 'no') filter.accountCreatedAt = { $exists: false };
    if (q.search) {
      const rx = new RegExp(escapeRegex(q.search), 'i');
      const phone = q.search.replace(/\D/g, '');
      filter.$or = [{ name: rx }, { email: rx }, ...(phone.length >= 4 ? [{ phone: new RegExp(phone) }] : [])];
    }
    const [items, total] = await Promise.all([
      this.customers
        .find(filter)
        .sort(SORTS[q.sort])
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .select('+passwordHash')
        .lean(),
      this.customers.countDocuments(filter),
    ]);
    return { items: items.map((c) => toCustomerRow(c as Customer)), total, page: q.page, limit: q.limit };
  }

  /** Total de clientes, quantos voltaram a comprar, quanto gastaram e ticket médio. */
  async summary(storeId: string) {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [total, returning, newLast30, accounts, [sums]] = await Promise.all([
      this.customers.countDocuments({ storeId }),
      this.customers.countDocuments({ storeId, ordersCount: { $gte: 2 } }),
      this.customers.countDocuments({ storeId, firstOrderAt: { $gte: since } }),
      this.customers.countDocuments({ storeId, accountCreatedAt: { $exists: true } }),
      this.customers.aggregate<{ spent: number; orders: number }>([
        { $match: { storeId: oid(storeId) } },
        { $group: { _id: null, spent: { $sum: '$totalSpentCents' }, orders: { $sum: '$ordersCount' } } },
      ]),
    ]);
    const spent = sums?.spent ?? 0;
    const orders = sums?.orders ?? 0;
    return {
      total,
      returning,
      newLast30,
      accounts,
      totalSpentCents: spent,
      averageTicketCents: orders ? Math.round(spent / orders) : 0,
    };
  }

  /** Ficha do cliente com os pedidos mais recentes (todos os status). */
  async get(storeId: string, id: string) {
    const c = await this.customers.findOne({ storeId, _id: id }).select('+passwordHash').lean();
    if (!c) throw notFound('Cliente não encontrado.');
    const orders = await this.orders.find({ storeId, customerId: id }).sort({ placedAt: -1 }).limit(50).lean();
    return {
      ...toCustomerRow(c as Customer),
      document: c.document ?? '',
      address: c.address ?? null,
      marketingOptIn: c.marketingOptIn,
      averageTicketCents: c.ordersCount ? Math.round(c.totalSpentCents / c.ordersCount) : 0,
      orders: orders.map((o) => toOrderRow(o as Order, (k) => this.uploads.url(k))),
    };
  }
}

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @Can(StorePolicy, 'operate')
  list(@CurrentUser() user: AuthUser, @Query({ schema: listCustomersQuery }) q: ListCustomersQuery) {
    return this.customers.list(user.storeId, q);
  }

  @Get('summary')
  @Can(StorePolicy, 'operate')
  summary(@CurrentUser() user: AuthUser) {
    return this.customers.summary(user.storeId);
  }

  @Get(':id')
  @Can(StorePolicy, 'operate')
  get(@CurrentUser() user: AuthUser, @Param('id', { schema: objectId }) id: string) {
    return this.customers.get(user.storeId, id);
  }
}
