import { type InferSchemaType, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../common/tenant.plugin.js';

/**
 * - `percent`: `value` é a porcentagem sobre os produtos (1 a 100).
 * - `fixed`: `value` é o valor em centavos, limitado ao total dos produtos.
 * - `free_shipping`: zera o frete (`value` fica 0).
 */
export const COUPON_TYPES = ['percent', 'fixed', 'free_shipping'] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

/**
 * Cupom de desconto da loja. O código é único na loja e sempre maiúsculo.
 * `usedCount` conta os pedidos não cancelados que usaram o cupom: sobe ao criar
 * o pedido (na mesma transação, respeitando `maxUses`) e desce ao cancelar.
 */
export const CouponSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    /** Anotação interna ("Campanha Dia dos Pais"). O cliente não vê. */
    description: { type: String, default: '' },
    type: { type: String, enum: COUPON_TYPES, required: true },
    value: { type: Number, required: true, min: 0, default: 0 },
    /** Valor mínimo em produtos para o cupom valer. */
    minSubtotalCents: { type: Number, default: 0, min: 0 },
    /** Limite de usos no total; `null` é sem limite. */
    maxUses: { type: Number, default: null, min: 1 },
    oncePerCustomer: { type: Boolean, default: false },
    /** Só para quem nunca comprou na loja. */
    firstOrderOnly: { type: Boolean, default: false },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    /** Pausado pela equipe quando `false`. */
    active: { type: Boolean, default: true },
    usedCount: { type: Number, default: 0, min: 0 },
    /** Parceiro que divulga o cupom (comissão nas vendas com ele). */
    partnerId: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, collection: 'coupons' },
);
CouponSchema.index({ storeId: 1, code: 1 }, { unique: true });
CouponSchema.index({ storeId: 1, partnerId: 1 });
CouponSchema.plugin(tenantPlugin);
export type Coupon = InferSchemaType<typeof CouponSchema> & { _id: Types.ObjectId; createdAt: Date };
export const COUPON_MODEL = 'Coupon';
