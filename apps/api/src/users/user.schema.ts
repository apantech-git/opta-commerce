import { type InferSchemaType, Schema } from 'mongoose';

/** Usuário da plataforma. Pode pertencer a mais de uma loja (via memberships). */
export const UserSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
  },
  { timestamps: true, collection: 'users' },
);

export type User = InferSchemaType<typeof UserSchema> & { _id: import('mongoose').Types.ObjectId };
export const USER_MODEL = 'User';
