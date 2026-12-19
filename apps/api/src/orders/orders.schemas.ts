import { type InferSchemaType, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../common/tenant.plugin.js';

export const AddressSchema = new Schema(
  {
    recipient: String,
    zip: String,
    street: String,
    number: String,
    complement: String,
    district: String,
    city: String,
    state: String,
  },
  { _id: false },
);

// ---------- Cliente (consumidor final da loja) ----------
/**
 * Nasce do primeiro pedido, identificado pelo e-mail dentro da loja. Os
 * números (pedidos e total gasto) contam só pedidos pagos e não cancelados,
 * e são mantidos pelo módulo de pedidos na mesma transação da mudança.
 */
export const CustomerSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, default: '' },
    /** CPF só com dígitos (pedido pela nota fiscal e pelo frete). */
    document: { type: String, default: '' },
    /** Endereço do último pedido. */
    address: { type: AddressSchema, default: undefined },
    marketingOptIn: { type: Boolean, default: false },
    ordersCount: { type: Number, default: 0, min: 0 },
    totalSpentCents: { type: Number, default: 0, min: 0 },
    firstOrderAt: Date,
    lastOrderAt: Date,

    // Conta na loja (login do cliente). Sem `accountCreatedAt`, o cliente só comprou sem conta.
    /** Quando a conta foi criada (cadastro por e-mail ou primeiro login social aceito). */
    accountCreatedAt: { type: Date, default: undefined },
    /** Senha do cadastro por e-mail (nunca sai da API). */
    passwordHash: { type: String, select: false, default: undefined },
    /** Identificadores do cliente no Google e no Facebook (login social). */
    googleId: { type: String, default: undefined },
    facebookId: { type: String, default: undefined },
    /** Aceite dos termos de uso e da política de privacidade da loja, com a versão aceita. */
    termsAcceptedAt: { type: Date, default: undefined },
    termsVersion: { type: String, default: undefined },
    lastLoginAt: { type: Date, default: undefined },
  },
  { timestamps: true, collection: 'customers' },
);
CustomerSchema.index({ storeId: 1, email: 1 }, { unique: true });
CustomerSchema.index({ storeId: 1, lastOrderAt: -1 });
CustomerSchema.index({ storeId: 1, googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } });
CustomerSchema.index({ storeId: 1, facebookId: 1 }, { unique: true, partialFilterExpression: { facebookId: { $type: 'string' } } });
CustomerSchema.index({ storeId: 1, accountCreatedAt: -1 }, { partialFilterExpression: { accountCreatedAt: { $type: 'date' } } });
CustomerSchema.plugin(tenantPlugin);
export type Customer = InferSchemaType<typeof CustomerSchema> & { _id: Types.ObjectId };
export const CUSTOMER_MODEL = 'Customer';

// ---------- Pedido ----------
/**
 * - `pending`: aguardando pagamento; o estoque fica reservado.
 * - `paid`: pago; o estoque já saiu do físico.
 * - `preparing`: em separação. `shipped`: enviado. `delivered`: entregue.
 * - `canceled`: cancelado; reserva liberada ou mercadoria devolvida ao estoque.
 */
export const ORDER_STATUS = ['pending', 'paid', 'preparing', 'shipped', 'delivered', 'canceled'] as const;
export type OrderStatus = (typeof ORDER_STATUS)[number];
export const PAYMENT_METHODS = ['pix', 'card'] as const;

const OrderItemSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, required: true },
    variantId: { type: Schema.Types.ObjectId, required: true },
    /** Cópia do momento da compra: o produto pode mudar depois. */
    name: { type: String, required: true },
    variantLabel: { type: String, default: '' },
    sku: { type: String, default: null },
    imageKey: { type: String, default: null },
    unitPriceCents: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    totalCents: { type: Number, required: true, min: 0 },
    /** Mês de assinatura já cobrado sem estoque para reservar: a loja precisa repor antes de enviar. */
    backorder: { type: Boolean, default: undefined },
  },
  { _id: false },
);

const OrderEventSchema = new Schema(
  {
    status: { type: String, enum: ORDER_STATUS, required: true },
    at: { type: Date, required: true },
    userId: { type: Schema.Types.ObjectId, default: null },
    note: { type: String, default: '' },
  },
  { _id: false },
);

export const OrderSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    /** Número sequencial da loja, mostrado como #1001. */
    number: { type: Number, required: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    customer: {
      name: { type: String, required: true },
      email: { type: String, required: true },
      phone: { type: String, default: '' },
      document: { type: String, default: '' },
    },
    items: { type: [OrderItemSchema], required: true },
    subtotalCents: { type: Number, required: true, min: 0 },
    shippingCents: { type: Number, required: true, min: 0, default: 0 },
    discountCents: { type: Number, required: true, min: 0, default: 0 },
    /** Cupom usado na compra (o código é cópia: o cupom pode mudar depois). */
    couponId: { type: Schema.Types.ObjectId, default: null },
    couponCode: { type: String, default: '' },
    /** Parceiro dono do cupom e a comissão dele nesta venda (fixada na compra). */
    partnerId: { type: Schema.Types.ObjectId, default: null },
    partnerCommissionCents: { type: Number, default: 0, min: 0 },
    totalCents: { type: Number, required: true, min: 0 },
    /** Comissão da Opta (2% do bruto), calculada ao criar. */
    platformFeeCents: { type: Number, required: true, min: 0 },
    status: { type: String, enum: ORDER_STATUS, required: true, default: 'pending' },
    payment: {
      method: { type: String, enum: PAYMENT_METHODS, required: true },
      installments: { type: Number, default: 1, min: 1 },
      paidAt: { type: Date, default: null },
      /** Cobrança no gateway (pedidos do checkout da loja). */
      provider: { type: String, default: undefined },
      chargeId: { type: String, default: undefined },
      /** Página de pagamento do gateway (cartão). */
      invoiceUrl: { type: String, default: undefined },
      /** Pix copia e cola e o QR Code (PNG em base64). */
      pixPayload: { type: String, default: undefined },
      pixImage: { type: String, default: undefined },
      /** Sem pagamento até aqui, o pedido é cancelado e a reserva liberada. */
      expiresAt: { type: Date, default: undefined },
      /** Última consulta da cobrança no gateway. */
      checkedAt: { type: Date, default: undefined },
    },
    shipping: {
      address: { type: AddressSchema, required: true },
      carrier: { type: String, default: '' },
      service: { type: String, default: '' },
      deadlineDays: { type: Number, default: null },
      /** Serviço cotado na transportadora (para a etiqueta depois). */
      serviceId: { type: String, default: '' },
      trackingCode: { type: String, default: '' },
      shippedAt: { type: Date, default: null },
      deliveredAt: { type: Date, default: null },
    },
    /** Recado do cliente na compra. */
    customerNote: { type: String, default: '' },
    cancelReason: { type: String, default: '' },
    /** Envio do mês de uma assinatura (cobrado automaticamente no cartão). */
    subscriptionId: { type: Schema.Types.ObjectId, default: null },
    /** Qual mês da assinatura (1 = primeiro). */
    subscriptionCycle: { type: Number, default: null },
    /** Código da página do pedido do cliente (link sem login). */
    accessToken: { type: String, default: undefined },
    /** Visitante no Google Analytics (só com o consentimento do cliente) e quando a compra foi enviada a ele. */
    analytics: {
      type: new Schema({ gaClientId: String, gaSessionId: String, sentAt: Date }, { _id: false }),
      default: undefined,
    },
    placedAt: { type: Date, required: true },
    /** Histórico de status, com quem mudou. */
    events: { type: [OrderEventSchema], default: [] },
  },
  { timestamps: true, collection: 'orders' },
);
OrderSchema.index({ storeId: 1, number: 1 }, { unique: true });
OrderSchema.index({ storeId: 1, status: 1, placedAt: -1 });
OrderSchema.index({ storeId: 1, customerId: 1, placedAt: -1 });
OrderSchema.index({ storeId: 1, placedAt: -1 });
OrderSchema.index({ storeId: 1, partnerId: 1, placedAt: -1 }, { partialFilterExpression: { partnerId: { $type: 'objectId' } } });
OrderSchema.index({ storeId: 1, couponId: 1, status: 1 }, { partialFilterExpression: { couponId: { $type: 'objectId' } } });
/** Pedidos do checkout esperando pagamento, para liberar a reserva dos que vencem. */
OrderSchema.index({ 'payment.expiresAt': 1 }, { partialFilterExpression: { status: 'pending' } });
OrderSchema.plugin(tenantPlugin);
type OrderDoc = InferSchemaType<typeof OrderSchema>;
/** Pagamento e entrega são sempre gravados juntos com o pedido. */
export type Order = OrderDoc & {
  _id: Types.ObjectId;
  customer: NonNullable<OrderDoc['customer']>;
  payment: NonNullable<OrderDoc['payment']>;
  shipping: NonNullable<OrderDoc['shipping']>;
};
export const ORDER_MODEL = 'Order';
