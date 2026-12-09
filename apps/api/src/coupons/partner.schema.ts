import { type InferSchemaType, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../common/tenant.plugin.js';

/** Loja parceira, influenciador(a) ou empresa que divulga cupons da loja. */
export const PARTNER_KINDS = ['store', 'creator', 'company'] as const;
export type PartnerKind = (typeof PARTNER_KINDS)[number];

/**
 * Parceiro que divulga cupons da loja. As vendas com os cupons dele geram
 * comissão (`commissionBps`, em centésimos de por cento: 1000 = 10%), que a
 * loja paga por fora e registra aqui como repasse.
 */
export const PartnerSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true, trim: true },
    kind: { type: String, enum: PARTNER_KINDS, required: true, default: 'store' },
    contactName: { type: String, default: '' },
    email: { type: String, default: '', lowercase: true, trim: true },
    /** Só dígitos. */
    phone: { type: String, default: '' },
    /** CNPJ ou CPF, só dígitos. */
    document: { type: String, default: '' },
    /** Chave Pix para os repasses. */
    pixKey: { type: String, default: '' },
    commissionBps: { type: Number, default: 0, min: 0, max: 5000 },
    notes: { type: String, default: '' },
    /** Encerrado pela loja quando `false`: sai das listas, o histórico fica. */
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'partners' },
);
PartnerSchema.index({ storeId: 1, name: 1 });
PartnerSchema.plugin(tenantPlugin);
export type Partner = InferSchemaType<typeof PartnerSchema> & { _id: Types.ObjectId; createdAt: Date };
export const PARTNER_MODEL = 'Partner';

/** Pagamento de comissão feito ao parceiro (fora do sistema, por Pix ou transferência). */
export const PartnerPayoutSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    partnerId: { type: Schema.Types.ObjectId, required: true },
    amountCents: { type: Number, required: true, min: 1 },
    paidAt: { type: Date, required: true },
    note: { type: String, default: '' },
    userId: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, collection: 'partner_payouts' },
);
PartnerPayoutSchema.index({ storeId: 1, partnerId: 1, paidAt: -1 });
PartnerPayoutSchema.plugin(tenantPlugin);
export type PartnerPayout = InferSchemaType<typeof PartnerPayoutSchema> & { _id: Types.ObjectId };
export const PARTNER_PAYOUT_MODEL = 'PartnerPayout';
