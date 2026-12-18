import { storeHost } from '@opta/shared';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Controller, Get, Injectable, Logger, Param, Query, Res } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Response } from 'express';
import type { Model, Types } from 'mongoose';
import { z } from 'zod';
import type { AuthUser } from '../common/auth-user.js';
import { notFound, unprocessable } from '../common/errors.js';
import { PlatformPolicy } from '../common/platform.policy.js';
import { objectId } from '../common/schemas.js';
import { type AnySheet, buildXlsx, sheet } from '../common/xlsx.js';
import { SOLD, TZ } from '../finance/finance.js';
import { setupSteps } from '../notifications/notifications.js';
import { CUSTOMER_MODEL, type Customer, ORDER_MODEL, type Order, type OrderStatus } from '../orders/orders.schemas.js';
import { STORE_MODEL, type Store } from '../stores/store.schema.js';
import { AdminService, type StoreRow } from './admin.js';

/**
 * Relatórios da administração da plataforma, em Excel (.xlsx): lojas,
 * pedidos, itens vendidos, clientes, financeiro por mês e entregas. Valem para
 * todas as lojas ou para uma, num período. Contêm dados pessoais dos clientes
 * das lojas (LGPD): só a equipe da Opta baixa, e cada download fica no log.
 */

export const REPORT_KINDS = ['completo', 'lojas', 'pedidos', 'itens', 'clientes', 'financeiro', 'entregas'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD.');
export const reportQuery = z.object({
  from: day,
  to: day,
  store: objectId.optional(),
});
export type ReportQuery = z.infer<typeof reportQuery>;

const DAY = 86_400_000;

const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'Aguardando pagamento',
  paid: 'Pago',
  preparing: 'Em separação',
  shipped: 'Enviado',
  delivered: 'Entregue',
  canceled: 'Cancelado',
};
const PAYMENTS_LABEL = { none: 'Não ativada', review: 'Em análise', rejected: 'Recusada', approved: 'Aprovada' } as const;
const isSold = (s: string) => (SOLD as string[]).includes(s);
const yesNo = (b: boolean) => (b ? 'Sim' : 'Não');
const paymentLabel = (p: { method: string; installments?: number | null }) =>
  p.method === 'pix' ? 'Pix' : (p.installments ?? 1) > 1 ? `Cartão ${p.installments}x` : 'Cartão à vista';

/** Soma dias úteis (seg. a sex.) a uma data: prazo das transportadoras. */
function addBusinessDays(from: Date, days: number) {
  const d = new Date(from);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return d;
}

const daysBetween = (a: Date, b: Date) => Math.round(((b.getTime() - a.getTime()) / DAY) * 10) / 10;

type StoreInfo = Pick<Store, 'name' | 'slug'> & { _id: Types.ObjectId };
type Period = { from: Date; to: Date; label: string };

type OrderLean = Order & { _id: Types.ObjectId };
type CustomerLean = Omit<Customer, 'passwordHash'> & { _id: Types.ObjectId; hasPassword: boolean };
type MonthRow = {
  store: string;
  month: string;
  orders: number;
  items: number;
  products: number;
  shipping: number;
  discount: number;
  gross: number;
  fee: number;
  partner: number;
  pix: number;
  card: number;
  canceled: number;
};
type ItemRow = { order: OrderLean; item: OrderLean['items'][number] };

@Injectable()
export class ReportsService {
  private readonly log = new Logger('Relatórios');

  constructor(
    @InjectModel(STORE_MODEL) private readonly stores: Model<Store>,
    @InjectModel(ORDER_MODEL) private readonly orders: Model<Order>,
    @InjectModel(CUSTOMER_MODEL) private readonly customers: Model<Customer>,
    private readonly admin: AdminService,
  ) {}

  /** Início e fim (exclusivo) do período, no horário de Brasília. */
  period(q: ReportQuery): Period {
    const from = new Date(`${q.from}T00:00:00-03:00`);
    const to = new Date(new Date(`${q.to}T00:00:00-03:00`).getTime() + DAY);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw unprocessable('Período inválido.');
    if (from >= to) throw unprocessable('A data inicial precisa ser antes da final.', { from: 'Depois da data final.' });
    const br = (s: string) => s.split('-').reverse().join('/');
    return { from, to, label: `${br(q.from)} a ${br(q.to)}` };
  }

  private async scope(storeId?: string): Promise<StoreInfo[]> {
    if (storeId) {
      const s = await this.stores.findById(storeId).select('name slug').lean();
      if (!s) throw notFound('Loja não encontrada.');
      return [s];
    }
    return this.stores.find().select('name slug').sort({ name: 1 }).lean();
  }

  /** Quantas linhas cada relatório teria (a tela mostra antes de baixar). */
  async counts(q: ReportQuery) {
    const p = this.period(q);
    const stores = await this.scope(q.store);
    const ids = stores.map((s) => s._id);
    if (!ids.length) return { stores: 0, orders: 0, items: 0, customers: 0, deliveries: 0, months: 0 };
    const inPeriod = { storeId: { $in: ids }, placedAt: { $gte: p.from, $lt: p.to } };
    const [orders, sold, customers, months] = await Promise.all([
      this.orders.countDocuments(inPeriod),
      this.orders.aggregate<{ n: number; items: number }>([
        { $match: { ...inPeriod, status: { $in: SOLD } } },
        { $group: { _id: null, n: { $sum: 1 }, items: { $sum: { $size: '$items' } } } },
      ]),
      this.customers.countDocuments({ storeId: { $in: ids } }),
      this.orders.aggregate<{ n: number }>([
        { $match: { ...inPeriod, status: { $in: SOLD } } },
        { $group: { _id: { s: '$storeId', m: { $dateToString: { format: '%Y-%m', date: '$placedAt', timezone: TZ } } } } },
        { $count: 'n' },
      ]),
    ]);
    const lines = await this.orders.aggregate<{ n: number }>([
      { $match: inPeriod },
      { $group: { _id: null, n: { $sum: { $size: '$items' } } } },
    ]);
    return {
      stores: stores.length,
      orders,
      items: lines[0]?.n ?? 0,
      customers,
      deliveries: sold[0]?.n ?? 0,
      months: months[0]?.n ?? 0,
    };
  }

  /** Monta a planilha pedida. */
  async build(kind: ReportKind, q: ReportQuery, by: AuthUser) {
    const p = this.period(q);
    const stores = await this.scope(q.store);
    const ids = stores.map((s) => s._id);
    const nameOf = new Map(stores.map((s) => [String(s._id), s.name]));
    const storeName = (id: Types.ObjectId) => nameOf.get(String(id)) ?? '';
    const need = (k: ReportKind) => kind === 'completo' || kind === k;

    const orders =
      need('pedidos') || need('itens') || need('entregas') || need('financeiro')
        ? ids.length
          ? await this.orders
              .find({ storeId: { $in: ids }, placedAt: { $gte: p.from, $lt: p.to } })
              .select('-accessToken -payment.pixPayload -payment.pixImage -events')
              .sort({ placedAt: 1 })
              .lean<OrderLean[]>()
          : []
        : [];

    const sheets: AnySheet[] = [];
    if (need('lojas')) sheets.push(await this.storesSheet(stores, p));
    if (need('pedidos')) sheets.push(this.ordersSheet(orders, storeName));
    if (need('itens')) sheets.push(this.itemsSheet(orders, storeName));
    if (need('clientes')) sheets.push(await this.customersSheet(ids, storeName));
    if (need('financeiro')) sheets.push(this.financeSheet(orders, storeName));
    if (need('entregas')) sheets.push(this.deliveriesSheet(orders, storeName));
    if (kind === 'completo') sheets.unshift(this.summarySheet(orders, stores, p, q.store ? stores[0]!.name : null));

    const scopeLabel = q.store ? stores[0]!.slug : 'todas-as-lojas';
    const filename = `opta-${kind}-${scopeLabel}-${q.from}-a-${q.to}.xlsx`;
    this.log.log(`${by.email} baixou "${kind}" (${q.store ? stores[0]!.slug : 'todas as lojas'}, ${p.label})`);
    return { filename, file: buildXlsx(sheets, { title: `Opta: relatório ${kind}, ${p.label}`, author: 'Opta Commerce' }) };
  }

  private summarySheet(orders: OrderLean[], stores: StoreInfo[], p: Period, single: string | null): AnySheet {
    const sold = orders.filter((o) => isSold(o.status));
    const sum = (f: (o: OrderLean) => number) => sold.reduce((t, o) => t + f(o), 0);
    const gross = sum((o) => o.totalCents);
    const fee = sum((o) => o.platformFeeCents);
    const partner = sum((o) => o.partnerCommissionCents ?? 0);
    type Line = { label: string; text?: string; money?: number; int?: number };
    const rows: Line[] = [
      { label: 'Lojas', text: single ?? `Todas (${stores.length})` },
      { label: 'Período', text: p.label },
      { label: 'Gerado em', text: new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: TZ }).format(new Date()) },
      { label: 'Pedidos no período (todos os status)', int: orders.length },
      { label: 'Pedidos pagos', int: sold.length },
      { label: 'Pedidos cancelados', int: orders.filter((o) => o.status === 'canceled').length },
      { label: 'Aguardando pagamento', int: orders.filter((o) => o.status === 'pending').length },
      { label: 'Vendas (bruto)', money: gross },
      { label: 'Produtos', money: sum((o) => o.subtotalCents) },
      { label: 'Frete', money: sum((o) => o.shippingCents) },
      { label: 'Descontos', money: sum((o) => o.discountCents) },
      { label: 'Comissão da Opta', money: fee },
      { label: 'Comissão de parceiros', money: partner },
      { label: 'Líquido das lojas', money: gross - fee - partner },
      { label: 'Ticket médio', money: sold.length ? Math.round(gross / sold.length) : 0 },
      { label: 'Esperando envio (pagos ou em separação)', int: orders.filter((o) => o.status === 'paid' || o.status === 'preparing').length },
    ];
    return sheet<Line>({
      name: 'Resumo',
      rows,
      columns: [
        { header: 'Indicador', width: 40, value: (r) => r.label },
        { header: 'Texto', width: 34, value: (r) => r.text },
        { header: 'Valor', type: 'money', width: 16, value: (r) => r.money },
        { header: 'Quantidade', type: 'int', width: 12, value: (r) => r.int },
      ],
    });
  }

  private async storesSheet(stores: StoreInfo[], p: Period): Promise<AnySheet> {
    const wanted = new Set(stores.map((s) => String(s._id)));
    const [rows, full] = await Promise.all([
      this.admin.rows(),
      this.stores.find({ _id: { $in: stores.map((s) => s._id) } }).lean(),
    ]);
    const ids = stores.map((s) => s._id);
    const inPeriod = ids.length
      ? await this.orders.aggregate<{ _id: Types.ObjectId; n: number; gross: number; fee: number }>([
          { $match: { storeId: { $in: ids }, status: { $in: SOLD }, placedAt: { $gte: p.from, $lt: p.to } } },
          { $group: { _id: '$storeId', n: { $sum: 1 }, gross: { $sum: '$totalCents' }, fee: { $sum: '$platformFeeCents' } } },
        ])
      : [];
    const periodOf = new Map(inPeriod.map((x) => [String(x._id), x]));
    const storeOf = new Map(full.map((s) => [String(s._id), s]));
    type R = { row: StoreRow; store: Store };
    const list: R[] = rows
      .filter((r) => wanted.has(r.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      .map((row) => ({ row, store: storeOf.get(row.id)! }));
    const per = (r: R) => periodOf.get(r.row.id);
    return sheet<R>({
      name: 'Lojas',
      rows: list,
      columns: [
        { header: 'Loja', width: 26, value: (r) => r.row.name },
        { header: 'Endereço da loja', width: 34, value: (r) => storeHost(r.row.slug) },
        { header: 'Situação', width: 11, value: (r) => (r.row.status === 'suspended' ? 'Suspensa' : 'No ar') },
        { header: 'Motivo da suspensão', width: 30, value: (r) => (r.row.status === 'suspended' ? r.store.suspension?.reason : '') },
        { header: 'Na Opta desde', type: 'date', value: (r) => r.row.createdAt },
        { header: 'Dona', width: 24, value: (r) => r.row.owner?.name },
        { header: 'E-mail da dona', width: 30, value: (r) => r.row.owner?.email },
        { header: 'Pessoas na equipe', type: 'int', value: (r) => r.row.members },
        { header: 'Razão social', width: 30, value: (r) => r.store.legalName },
        { header: 'CPF ou CNPJ', width: 18, value: (r) => r.store.document },
        { header: 'E-mail de contato', width: 30, value: (r) => r.store.email },
        { header: 'WhatsApp', width: 15, value: (r) => r.store.whatsapp },
        { header: 'Cidade', width: 18, value: (r) => r.store.address?.city },
        { header: 'UF', width: 5, value: (r) => r.store.address?.state },
        { header: 'Modelo da loja', width: 14, value: (r) => r.store.appearance?.template },
        { header: 'Configuração (passos feitos)', type: 'int', value: (r) => r.row.setup.done },
        {
          header: 'Falta configurar',
          width: 40,
          value: (r) =>
            setupSteps(r.store, r.row.products)
              .filter((s) => !s.done)
              .map((s) => s.label)
              .join(', '),
        },
        { header: 'Pagamentos (Asaas)', width: 14, value: (r) => PAYMENTS_LABEL[r.row.payments] },
        { header: 'Produtos à venda', type: 'int', value: (r) => r.row.products },
        { header: 'Clientes', type: 'int', value: (r) => r.row.customers },
        { header: 'Clientes com conta', type: 'int', value: (r) => r.row.accounts },
        { header: 'Pedidos pagos no período', type: 'int', value: (r) => per(r)?.n ?? 0 },
        { header: 'Vendas no período', type: 'money', value: (r) => per(r)?.gross ?? 0 },
        { header: 'Comissão da Opta no período', type: 'money', value: (r) => per(r)?.fee ?? 0 },
        { header: 'Pedidos pagos (total)', type: 'int', value: (r) => r.row.ordersCount },
        { header: 'Vendas (total)', type: 'money', value: (r) => r.row.gmvCents },
        { header: 'Comissão da Opta (total)', type: 'money', value: (r) => r.row.feeCents },
        { header: 'Esperando envio', type: 'int', value: (r) => r.row.toShip },
        { header: 'Último pedido pago', type: 'datetime', value: (r) => r.row.lastOrderAt },
        { header: 'Pede atenção', width: 40, value: (r) => r.row.attention.map((a) => a.title).join(', ') },
      ],
    });
  }

  private ordersSheet(orders: OrderLean[], storeName: (id: Types.ObjectId) => string): AnySheet {
    return sheet<OrderLean>({
      name: 'Pedidos',
      rows: orders,
      columns: [
        { header: 'Loja', width: 22, value: (o) => storeName(o.storeId) },
        { header: 'Pedido', type: 'code', width: 9, value: (o) => o.number },
        { header: 'Data', type: 'datetime', value: (o) => o.placedAt },
        { header: 'Status', width: 20, value: (o) => STATUS_LABEL[o.status] },
        { header: 'Cliente', width: 26, value: (o) => o.customer.name },
        { header: 'E-mail', width: 30, value: (o) => o.customer.email },
        { header: 'Telefone', width: 15, value: (o) => o.customer.phone },
        { header: 'CPF', width: 14, value: (o) => o.customer.document },
        { header: 'Itens', type: 'int', width: 7, value: (o) => o.items.reduce((t, i) => t + i.quantity, 0) },
        { header: 'Produtos', type: 'money', value: (o) => o.subtotalCents },
        { header: 'Frete', type: 'money', value: (o) => o.shippingCents },
        { header: 'Desconto', type: 'money', value: (o) => o.discountCents },
        { header: 'Cupom', width: 14, value: (o) => o.couponCode },
        { header: 'Total', type: 'money', value: (o) => o.totalCents },
        { header: 'Pagamento', width: 15, value: (o) => paymentLabel(o.payment) },
        { header: 'Pago em', type: 'datetime', value: (o) => o.payment.paidAt },
        { header: 'Comissão da Opta', type: 'money', value: (o) => (isSold(o.status) ? o.platformFeeCents : null) },
        { header: 'Comissão do parceiro', type: 'money', value: (o) => (isSold(o.status) ? (o.partnerCommissionCents ?? 0) : null) },
        {
          header: 'Líquido da loja',
          type: 'money',
          value: (o) => (isSold(o.status) ? o.totalCents - o.platformFeeCents - (o.partnerCommissionCents ?? 0) : null),
        },
        { header: 'Cidade', width: 18, value: (o) => o.shipping.address.city },
        { header: 'UF', width: 5, value: (o) => o.shipping.address.state },
        { header: 'Recado do cliente', width: 30, value: (o) => o.customerNote },
        { header: 'Motivo do cancelamento', width: 30, value: (o) => o.cancelReason },
      ],
    });
  }

  private itemsSheet(orders: OrderLean[], storeName: (id: Types.ObjectId) => string): AnySheet {
    const rows: ItemRow[] = orders.flatMap((order) => order.items.map((item) => ({ order, item })));
    return sheet<ItemRow>({
      name: 'Itens vendidos',
      rows,
      columns: [
        { header: 'Loja', width: 22, value: (r) => storeName(r.order.storeId) },
        { header: 'Pedido', type: 'code', width: 9, value: (r) => r.order.number },
        { header: 'Data', type: 'datetime', value: (r) => r.order.placedAt },
        { header: 'Status do pedido', width: 20, value: (r) => STATUS_LABEL[r.order.status] },
        { header: 'Produto', width: 34, value: (r) => r.item.name },
        { header: 'Variação', width: 18, value: (r) => r.item.variantLabel },
        { header: 'SKU', width: 16, value: (r) => r.item.sku },
        { header: 'Quantidade', type: 'int', value: (r) => r.item.quantity },
        { header: 'Preço unitário', type: 'money', value: (r) => r.item.unitPriceCents },
        { header: 'Total do item', type: 'money', value: (r) => r.item.totalCents },
      ],
    });
  }

  /** Clientes: o cadastro inteiro das lojas (o período não se aplica). A senha nunca sai do banco. */
  private async customersSheet(ids: Types.ObjectId[], storeName: (id: Types.ObjectId) => string): Promise<AnySheet> {
    const rows = ids.length
      ? await this.customers.aggregate<CustomerLean>([
          { $match: { storeId: { $in: ids } } },
          { $addFields: { hasPassword: { $eq: [{ $type: '$passwordHash' }, 'string'] } } },
          { $project: { passwordHash: 0 } },
          { $sort: { storeId: 1, name: 1 } },
        ])
      : [];
    const via = (c: CustomerLean) =>
      [c.hasPassword && 'E-mail e senha', c.googleId && 'Google', c.facebookId && 'Facebook'].filter(Boolean).join(', ');
    return sheet<CustomerLean>({
      name: 'Clientes',
      rows,
      columns: [
        { header: 'Loja', width: 22, value: (c) => storeName(c.storeId) },
        { header: 'Nome', width: 26, value: (c) => c.name },
        { header: 'E-mail', width: 30, value: (c) => c.email },
        { header: 'Telefone', width: 15, value: (c) => c.phone },
        { header: 'CPF', width: 14, value: (c) => c.document },
        { header: 'Cidade', width: 18, value: (c) => c.address?.city },
        { header: 'UF', width: 5, value: (c) => c.address?.state },
        { header: 'Tem conta na loja', width: 10, value: (c) => yesNo(!!c.accountCreatedAt) },
        { header: 'Entra com', width: 22, value: (c) => (c.accountCreatedAt ? via(c) : '') },
        { header: 'Conta criada em', type: 'datetime', value: (c) => c.accountCreatedAt },
        { header: 'Aceitou os termos em', type: 'datetime', value: (c) => c.termsAcceptedAt },
        { header: 'Versão dos termos', width: 12, value: (c) => c.termsVersion },
        { header: 'Último acesso', type: 'datetime', value: (c) => c.lastLoginAt },
        { header: 'Aceita novidades', width: 10, value: (c) => yesNo(!!c.marketingOptIn) },
        { header: 'Compras pagas', type: 'int', value: (c) => c.ordersCount },
        { header: 'Total gasto', type: 'money', value: (c) => c.totalSpentCents },
        { header: 'Primeira compra', type: 'datetime', value: (c) => c.firstOrderAt },
        { header: 'Última compra', type: 'datetime', value: (c) => c.lastOrderAt },
      ],
    });
  }

  /** Por loja e por mês, só pedidos pagos (cancelados contam à parte). */
  private financeSheet(orders: OrderLean[], storeName: (id: Types.ObjectId) => string): AnySheet {
    const monthKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' });
    const by = new Map<string, MonthRow>();
    for (const o of orders) {
      const month = monthKey.format(o.placedAt).slice(0, 7);
      const key = `${String(o.storeId)}|${month}`;
      let r = by.get(key);
      if (!r) {
        r = { store: storeName(o.storeId), month, orders: 0, items: 0, products: 0, shipping: 0, discount: 0, gross: 0, fee: 0, partner: 0, pix: 0, card: 0, canceled: 0 };
        by.set(key, r);
      }
      if (o.status === 'canceled') r.canceled++;
      if (!isSold(o.status)) continue;
      r.orders++;
      r.items += o.items.reduce((t, i) => t + i.quantity, 0);
      r.products += o.subtotalCents;
      r.shipping += o.shippingCents;
      r.discount += o.discountCents;
      r.gross += o.totalCents;
      r.fee += o.platformFeeCents;
      r.partner += o.partnerCommissionCents ?? 0;
      if (o.payment.method === 'pix') r.pix += o.totalCents;
      else r.card += o.totalCents;
    }
    const rows = [...by.values()].sort((a, b) => a.store.localeCompare(b.store, 'pt-BR') || a.month.localeCompare(b.month));
    return sheet<MonthRow>({
      name: 'Financeiro',
      rows,
      columns: [
        { header: 'Loja', width: 22, value: (r) => r.store },
        { header: 'Mês', width: 9, value: (r) => `${r.month.slice(5)}/${r.month.slice(0, 4)}` },
        { header: 'Pedidos pagos', type: 'int', value: (r) => r.orders },
        { header: 'Itens vendidos', type: 'int', value: (r) => r.items },
        { header: 'Produtos', type: 'money', value: (r) => r.products },
        { header: 'Frete', type: 'money', value: (r) => r.shipping },
        { header: 'Descontos', type: 'money', value: (r) => r.discount },
        { header: 'Vendas (bruto)', type: 'money', value: (r) => r.gross },
        { header: 'Comissão da Opta', type: 'money', value: (r) => r.fee },
        { header: 'Comissão de parceiros', type: 'money', value: (r) => r.partner },
        { header: 'Líquido da loja', type: 'money', value: (r) => r.gross - r.fee - r.partner },
        { header: 'Ticket médio', type: 'money', value: (r) => (r.orders ? Math.round(r.gross / r.orders) : 0) },
        { header: 'Vendido no Pix', type: 'money', value: (r) => r.pix },
        { header: 'Vendido no cartão', type: 'money', value: (r) => r.card },
        { header: 'Pedidos cancelados', type: 'int', value: (r) => r.canceled },
      ],
    });
  }

  /** Pedidos pagos e a situação da entrega, com a previsão pelo prazo da transportadora. */
  private deliveriesSheet(orders: OrderLean[], storeName: (id: Types.ObjectId) => string): AnySheet {
    const now = new Date();
    const rows = orders.filter((o) => isSold(o.status));
    const expected = (o: OrderLean) =>
      o.shipping.shippedAt && o.shipping.deadlineDays ? addBusinessDays(o.shipping.shippedAt, o.shipping.deadlineDays) : null;
    const situation = (o: OrderLean) =>
      o.status === 'delivered' ? 'Entregue' : o.status === 'shipped' ? 'A caminho' : o.status === 'preparing' ? 'Em separação' : 'Aguardando envio';
    const late = (o: OrderLean) => {
      const e = expected(o);
      if (!e) return null;
      const end = o.shipping.deliveredAt ?? now;
      return yesNo(end.getTime() > e.getTime() + DAY - 1);
    };
    return sheet<OrderLean>({
      name: 'Entregas',
      rows,
      columns: [
        { header: 'Loja', width: 22, value: (o) => storeName(o.storeId) },
        { header: 'Pedido', type: 'code', width: 9, value: (o) => o.number },
        { header: 'Data do pedido', type: 'datetime', value: (o) => o.placedAt },
        { header: 'Pago em', type: 'datetime', value: (o) => o.payment.paidAt },
        { header: 'Situação da entrega', width: 18, value: situation },
        { header: 'Destinatário', width: 26, value: (o) => o.shipping.address.recipient || o.customer.name },
        { header: 'Cidade', width: 18, value: (o) => o.shipping.address.city },
        { header: 'UF', width: 5, value: (o) => o.shipping.address.state },
        { header: 'CEP', width: 10, value: (o) => o.shipping.address.zip },
        { header: 'Transportadora', width: 16, value: (o) => o.shipping.carrier },
        { header: 'Serviço', width: 14, value: (o) => o.shipping.service },
        { header: 'Prazo (dias úteis)', type: 'int', value: (o) => o.shipping.deadlineDays },
        { header: 'Código de rastreio', width: 18, value: (o) => o.shipping.trackingCode },
        { header: 'Enviado em', type: 'datetime', value: (o) => o.shipping.shippedAt },
        { header: 'Entrega prevista', type: 'date', value: expected },
        { header: 'Entregue em', type: 'datetime', value: (o) => o.shipping.deliveredAt },
        {
          header: 'Dias até enviar',
          type: 'decimal',
          value: (o) => (o.shipping.shippedAt && o.payment.paidAt ? daysBetween(o.payment.paidAt, o.shipping.shippedAt) : null),
        },
        {
          header: 'Dias até entregar',
          type: 'decimal',
          value: (o) => (o.shipping.deliveredAt && o.shipping.shippedAt ? daysBetween(o.shipping.shippedAt, o.shipping.deliveredAt) : null),
        },
        { header: 'Atrasada', width: 9, value: late },
        { header: 'Frete cobrado', type: 'money', value: (o) => o.shippingCents },
      ],
    });
  }
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@Controller('admin/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('counts')
  @Can(PlatformPolicy, 'admin')
  counts(@Query({ schema: reportQuery }) q: ReportQuery) {
    return this.reports.counts(q);
  }

  @Get(':kind')
  @Can(PlatformPolicy, 'admin')
  async download(
    @Param('kind', { schema: z.enum(REPORT_KINDS) }) kind: ReportKind,
    @Query({ schema: reportQuery }) q: ReportQuery,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    const { filename, file } = await this.reports.build(kind, q, user);
    res.setHeader('Content-Type', XLSX_TYPE);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    // Dados pessoais: nada de cache no navegador nem em proxies.
    res.setHeader('Cache-Control', 'no-store');
    res.send(file);
  }
}
