import { type InferSchemaType, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../common/tenant.plugin.js';

/**
 * Conta do Instagram conectada à loja (uma por loja). O token de acesso fica
 * criptografado (AES-256-GCM) e nunca sai da API; é renovado antes dos 60 dias.
 */
export const SocialAccountSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true },
    provider: { type: String, enum: ['instagram'], required: true, default: 'instagram' },
    /** Id da conta no Instagram. */
    externalId: { type: String, required: true },
    username: { type: String, required: true },
    name: { type: String, default: '' },
    pictureUrl: { type: String, default: null },
    accountType: { type: String, default: '' },
    followersCount: { type: Number, default: 0 },
    followsCount: { type: Number, default: 0 },
    mediaCount: { type: Number, default: 0 },
    permissions: { type: [String], default: [] },
    tokenSealed: { type: String, required: true, select: false },
    tokenExpiresAt: { type: Date, required: true },
    tokenRefreshedAt: { type: Date, required: true },
    /** `expired`: a Meta recusou o token (venceu ou o acesso foi removido): reconectar. */
    status: { type: String, enum: ['active', 'expired'], default: 'active' },
    connectedBy: { type: Schema.Types.ObjectId, default: null },
    connectedAt: { type: Date, required: true },
    syncedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'social_accounts' },
);
SocialAccountSchema.index({ storeId: 1, provider: 1 }, { unique: true });
SocialAccountSchema.index({ provider: 1, externalId: 1 }, { unique: true });
SocialAccountSchema.index({ status: 1, tokenExpiresAt: 1 });
SocialAccountSchema.plugin(tenantPlugin);
export type SocialAccount = InferSchemaType<typeof SocialAccountSchema> & { _id: Types.ObjectId };
export const SOCIAL_ACCOUNT_MODEL = 'SocialAccount';

/**
 * Retrato diário da conta (seguidores e posts). A Meta só dá a série de
 * seguidores dos últimos 30 dias e para contas com 100 ou mais: o histórico
 * de crescimento sai daqui, desde a conexão.
 */
export const SocialSnapshotSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true },
    accountId: { type: Schema.Types.ObjectId, required: true },
    /** AAAA-MM-DD no horário de Brasília. */
    day: { type: String, required: true },
    followersCount: { type: Number, required: true },
    mediaCount: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'social_snapshots' },
);
SocialSnapshotSchema.index({ storeId: 1, accountId: 1, day: 1 }, { unique: true });
SocialSnapshotSchema.plugin(tenantPlugin);
export type SocialSnapshot = InferSchemaType<typeof SocialSnapshotSchema> & { _id: Types.ObjectId };
export const SOCIAL_SNAPSHOT_MODEL = 'SocialSnapshot';
