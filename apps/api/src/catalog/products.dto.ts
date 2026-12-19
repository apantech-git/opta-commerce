import { z } from 'zod';
import { cents, objectId, pageQuery, slug } from '../common/schemas.js';
import { PRODUCT_STATUS, type Variant } from './catalog.schemas.js';

const int = z.number().int().min(0);

export const variantInput = z
  .object({
    /** Com `id`, atualiza a variação; sem, cria uma nova. */
    id: objectId.optional(),
    sku: z.string().trim().min(1).max(60).nullable().optional(),
    options: z.record(z.string(), z.string().trim().min(1).max(40)).default({}),
    priceCents: cents,
    compareAtPriceCents: cents.nullable().optional(),
    weightGrams: int.max(100_000).nullable().optional(),
    dimensions: z
      .object({ lengthCm: int.max(500), widthCm: int.max(500), heightCm: int.max(500) })
      .nullable()
      .optional(),
    /** Saldo inicial. Só vale ao criar a variação; depois, use o estoque. */
    stock: int.max(1_000_000).optional(),
    minStock: int.max(1_000_000).optional(),
    active: z.boolean().optional(),
  })
  .refine((v) => v.compareAtPriceCents == null || v.compareAtPriceCents > v.priceCents, {
    message: 'O preço "de" precisa ser maior que o preço de venda.',
    path: ['compareAtPriceCents'],
  });
export type VariantInput = z.infer<typeof variantInput>;

const option = z.object({
  name: z.string().trim().min(1).max(30),
  values: z.array(z.string().trim().min(1).max(40)).min(1).max(50),
});

// Campos sem valor padrão: a edição (parcial) não pode inventar valores que o cliente não mandou.
const fields = {
  name: z.string().trim().min(2).max(120),
  slug,
  description: z.string().max(10_000),
  status: z.enum(PRODUCT_STATUS),
  categoryIds: z.array(objectId).max(20),
  images: z.array(z.object({ id: objectId, alt: z.string().trim().max(120).default('') })).max(12),
  options: z.array(option).max(3),
  featured: z.boolean(),
  subscription: z.boolean(),
  seo: z.object({ title: z.string().trim().max(70), description: z.string().trim().max(160) }).partial(),
};

export const createProductSchema = z.object({
  name: fields.name,
  slug: fields.slug.optional(),
  description: fields.description.default(''),
  status: fields.status.default('draft'),
  categoryIds: fields.categoryIds.default([]),
  images: fields.images.default([]),
  options: fields.options.default([]),
  featured: fields.featured.default(false),
  subscription: fields.subscription.default(false),
  seo: fields.seo.optional(),
  variants: z.array(variantInput).min(1, 'Cadastre pelo menos uma variação.').max(100),
});
export type CreateProductDto = z.infer<typeof createProductSchema>;

export const updateProductSchema = z
  .object({
    ...fields,
    /** Lista completa: as que ficarem de fora são desativadas. */
    variants: z.array(variantInput).min(1).max(100),
  })
  .partial();
export type UpdateProductDto = z.infer<typeof updateProductSchema>;

export const listProductsQuery = pageQuery.extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(PRODUCT_STATUS).optional(),
  categoryId: objectId.optional(),
  lowStock: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  sort: z.enum(['-createdAt', 'createdAt', 'name', '-name', '-updatedAt']).default('-createdAt'),
});
export type ListProductsQuery = z.infer<typeof listProductsQuery>;

/** Estoque baixo: há estoque mínimo definido e o disponível chegou nele. */
export const isLow = (v: { stock: number; reserved: number; minStock?: number | null }) =>
  (v.minStock ?? 0) > 0 && v.stock - v.reserved <= (v.minStock ?? 0);

export function toVariantDto(v: Variant) {
  const options = v.options instanceof Map ? Object.fromEntries(v.options) : (v.options ?? {});
  return {
    id: String(v._id),
    sku: v.sku ?? null,
    options: options as Record<string, string>,
    priceCents: v.priceCents,
    compareAtPriceCents: v.compareAtPriceCents ?? null,
    weightGrams: v.weightGrams ?? null,
    dimensions: v.dimensions?.lengthCm != null ? v.dimensions : null,
    stock: v.stock,
    reserved: v.reserved,
    available: v.stock - v.reserved,
    minStock: v.minStock ?? 0,
    lowStock: isLow(v),
    active: v.active,
  };
}
