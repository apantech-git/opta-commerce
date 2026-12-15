import { STORE_SLUG } from '@opta/shared';
import { z } from 'zod';
import { parseDocument } from '../common/br.js';
import { slug } from '../common/schemas.js';
import { ROLES } from './membership.schema.js';
import { RESERVED_SLUGS, type Store } from './store.schema.js';

export const storeSlug = slug
  .max(STORE_SLUG.max, `Use até ${STORE_SLUG.max} caracteres.`)
  .refine((s) => !RESERVED_SLUGS.has(s), 'Esse endereço é reservado. Escolha outro.');

const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''))
  .pipe(z.string().regex(/^\d{10,13}$/, 'Telefone inválido. Use DDD e número.'));

const address = z.object({
  zip: z
    .string()
    .transform((v) => v.replace(/\D/g, ''))
    .pipe(z.string().length(8, 'CEP deve ter 8 dígitos.')),
  street: z.string().trim().min(1).max(200),
  number: z.string().trim().min(1).max(20),
  complement: z.string().trim().max(100).optional(),
  district: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(100),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Use a sigla do estado (ex.: SP).'),
});

/** Campo opcional que o lojista pode apagar: vazio ou `null` viram `null` (o campo sai da loja). */
const clearable = <T extends z.ZodType>(schema: T) =>
  z.union([z.null(), z.literal('').transform(() => null), schema]);

export const updateStoreSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe o nome da loja.').max(80),
    legalName: clearable(z.string().trim().max(120)),
    document: clearable(
      z.string().transform((value, ctx) => {
        const parsed = parseDocument(value);
        if (!parsed) {
          ctx.addIssue({ code: 'custom', message: 'CPF ou CNPJ inválido.' });
          return z.NEVER;
        }
        return parsed;
      }),
    ),
    email: clearable(z.email('E-mail inválido.').toLowerCase()),
    phone: clearable(phone),
    whatsapp: clearable(phone),
    address: z.union([z.null(), address]),
  })
  .partial();
export type UpdateStoreDto = z.infer<typeof updateStoreSchema>;

export const addMemberSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().toLowerCase(),
  role: z.enum(ROLES),
  /** Senha provisória: só usada se o e-mail ainda não tem conta. */
  password: z.string().min(8).max(200).optional(),
});
export type AddMemberDto = z.infer<typeof addMemberSchema>;

export const changeSlugSchema = z.object({ slug: storeSlug });
export type ChangeSlugDto = z.infer<typeof changeSlugSchema>;

export const updateMemberSchema = z.object({ role: z.enum(ROLES) });

export function toStoreDto(store: Store) {
  return {
    id: String(store._id),
    name: store.name,
    slug: store.slug,
    previousSlugs: store.previousSlugs ?? [],
    slugChangedAt: store.slugChangedAt ?? null,
    legalName: store.legalName ?? null,
    documentType: store.documentType ?? null,
    document: store.document ?? null,
    email: store.email ?? null,
    phone: store.phone ?? null,
    whatsapp: store.whatsapp ?? null,
    address: store.address ?? null,
    status: store.status,
    createdAt: store.createdAt,
  };
}
