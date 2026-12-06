import { type InferSchemaType, Schema, type Types } from 'mongoose';
import { tenantPlugin } from '../common/tenant.plugin.js';

export const ROLES = ['owner', 'staff'] as const;
export type Role = (typeof ROLES)[number];

/** Liga um usuário a uma loja, com o papel dele ali. */
export const MembershipSchema = new Schema(
  {
    storeId: { type: Schema.Types.ObjectId, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    role: { type: String, enum: ROLES, required: true },
  },
  { timestamps: true, collection: 'memberships' },
);
MembershipSchema.index({ storeId: 1, userId: 1 }, { unique: true });
MembershipSchema.plugin(tenantPlugin);

export type Membership = InferSchemaType<typeof MembershipSchema> & { _id: Types.ObjectId };
export const MEMBERSHIP_MODEL = 'Membership';
