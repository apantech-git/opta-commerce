import { type InferSchemaType, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../common/tenant.plugin.js';

export const SOCIAL_PROVIDERS = ['google', 'facebook'] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

/**
 * Sessão do cliente na loja virtual. O código fica num cookie httpOnly da
 * própria loja; aqui só o hash dele (SHA-256), para um vazamento do banco não
 * abrir sessões. O Mongo apaga as vencidas sozinho (índice TTL).
 */
export const CustomerSessionSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'customer_sessions' },
);
CustomerSessionSchema.index({ storeId: 1, tokenHash: 1 }, { unique: true });
CustomerSessionSchema.index({ storeId: 1, customerId: 1 });
CustomerSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
CustomerSessionSchema.plugin(tenantPlugin);
export type CustomerSession = InferSchemaType<typeof CustomerSessionSchema> & { _id: Types.ObjectId };
export const CUSTOMER_SESSION_MODEL = 'CustomerSession';

/**
 * Passagem de uso único do login social, válida por poucos minutos:
 * - `login`: a conta já existe; a loja troca o código por uma sessão.
 * - `signup`: conta nova; a loja mostra os termos e só cria a conta com o aceite.
 */
export const CustomerTicketSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    kind: { type: String, enum: ['login', 'signup'], required: true },
    codeHash: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, default: null },
    provider: { type: String, enum: SOCIAL_PROVIDERS, required: true },
    providerId: { type: String, required: true },
    email: { type: String, default: '' },
    name: { type: String, default: '' },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'customer_tickets' },
);
CustomerTicketSchema.index({ storeId: 1, codeHash: 1 }, { unique: true });
CustomerTicketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
CustomerTicketSchema.plugin(tenantPlugin);
export type CustomerTicket = InferSchemaType<typeof CustomerTicketSchema> & { _id: Types.ObjectId };
export const CUSTOMER_TICKET_MODEL = 'CustomerTicket';
