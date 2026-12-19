import { type InferSchemaType, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../common/tenant.plugin.js';
import { AddressSchema } from '../orders/orders.schemas.js';

/**
 * - `pending`: criada aqui, esperando o gateway aceitar o cartão (some se ele recusar).
 * - `active`: cobrando todo mês.
 * - `past_due`: a última cobrança foi recusada no cartão (o gateway tenta de novo).
 * - `canceled`: encerrada (pelo cliente, pela loja ou no gateway). Não cobra mais.
 */
export const SUBSCRIPTION_STATUS = ['pending', 'active', 'past_due', 'canceled'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUS)[number];
export const CANCELED_BY = ['customer', 'store', 'gateway'] as const;
export type CanceledBy = (typeof CANCELED_BY)[number];

/** Mês cobrado e o pedido que ele virou (um pedido por cobrança paga). */
const CycleSchema = new Schema(
  {
    cycle: { type: Number, required: true },
    chargeId: { type: String, required: true },
    dueDate: { type: String, default: '' },
    paidAt: { type: Date, default: null },
    orderId: { type: Schema.Types.ObjectId, default: null },
    orderNumber: { type: Number, default: null },
  },
  { _id: false },
);

/**
 * Assinatura mensal de um produto: cobrança automática no cartão (no gateway,
 * na conta do lojista) e um pedido por mês pago, que segue o fluxo normal de
 * envio. Do cartão guardamos só a bandeira e os 4 últimos números.
 */
export const SubscriptionSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    customer: {
      name: { type: String, required: true },
      email: { type: String, required: true },
      phone: { type: String, default: '' },
      document: { type: String, default: '' },
    },
    productId: { type: Schema.Types.ObjectId, required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    /** Cópia da adesão: o produto pode mudar depois. */
    item: {
      name: { type: String, required: true },
      variantLabel: { type: String, default: '' },
      imageKey: { type: String, default: null },
    },
    /** Preço do produto e frete combinados na adesão: o valor mensal não muda sozinho. */
    priceCents: { type: Number, required: true, min: 0 },
    shippingCents: { type: Number, required: true, min: 0 },
    totalCents: { type: Number, required: true, min: 0 },
    shipping: {
      address: { type: AddressSchema, required: true },
      carrier: { type: String, default: '' },
      service: { type: String, default: '' },
      deadlineDays: { type: Number, default: null },
      serviceId: { type: String, default: '' },
    },
    status: { type: String, enum: SUBSCRIPTION_STATUS, required: true, default: 'pending' },
    gateway: {
      provider: { type: String, default: 'asaas' },
      subscriptionId: { type: String, default: undefined },
    },
    card: { brand: { type: String, default: '' }, last4: { type: String, default: '' } },
    /** Próxima cobrança, segundo o gateway (AAAA-MM-DD). */
    nextChargeDate: { type: String, default: null },
    cycles: { type: [CycleSchema], default: [] },
    /** Versão dos termos (com as regras da assinatura) aceita na adesão. */
    termsVersion: { type: String, default: '' },
    startedAt: { type: Date, default: null },
    canceledAt: { type: Date, default: null },
    canceledBy: { type: String, enum: CANCELED_BY, default: undefined },
    cancelReason: { type: String, default: '' },
    /** Última consulta ao gateway. */
    checkedAt: { type: Date, default: undefined },
  },
  { timestamps: true, collection: 'subscriptions' },
);
SubscriptionSchema.index({ storeId: 1, status: 1, createdAt: -1 });
SubscriptionSchema.index({ storeId: 1, customerId: 1, createdAt: -1 });
SubscriptionSchema.index({ storeId: 1, canceledAt: -1 }, { partialFilterExpression: { status: 'canceled' } });
SubscriptionSchema.index({ 'gateway.subscriptionId': 1 }, { partialFilterExpression: { 'gateway.subscriptionId': { $type: 'string' } } });
SubscriptionSchema.plugin(tenantPlugin);
type SubscriptionDoc = InferSchemaType<typeof SubscriptionSchema>;
export type Subscription = SubscriptionDoc & {
  _id: Types.ObjectId;
  customer: NonNullable<SubscriptionDoc['customer']>;
  item: NonNullable<SubscriptionDoc['item']>;
  shipping: NonNullable<SubscriptionDoc['shipping']>;
};
export const SUBSCRIPTION_MODEL = 'Subscription';
