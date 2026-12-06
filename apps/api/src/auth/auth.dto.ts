import { z } from 'zod';
import { objectId } from '../common/schemas.js';
import { storeSlug } from '../stores/stores.dto.js';

const email = z.email().toLowerCase().trim();
const newPassword = z.string().min(8, 'A senha precisa de pelo menos 8 caracteres.').max(200);

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(200),
  remember: z.boolean().default(true),
  /** Loja a abrir, para quem tem mais de uma. Sem ela, a primeira. */
  storeId: objectId.optional(),
});
export type LoginDto = z.infer<typeof loginSchema>;

export const signupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email,
  password: newPassword,
  store: z.object({
    name: z.string().trim().min(2).max(80),
    slug: storeSlug,
  }),
});
export type SignupDto = z.infer<typeof signupSchema>;

export const switchStoreSchema = z.object({ storeId: objectId });

export const updateMeSchema = z.object({ name: z.string().trim().min(2).max(80) });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword,
});
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>;
