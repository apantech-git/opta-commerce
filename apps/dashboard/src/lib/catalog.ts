import { api } from './api.ts'
import { changed } from './notifications.ts'

/** Tipos e chamadas de categorias, produtos e fotos (espelham a API). */

export type ProductStatus = 'draft' | 'active' | 'archived'

export const statusLabel: Record<ProductStatus, string> = {
  draft: 'Rascunho',
  active: 'À venda',
  archived: 'Arquivado',
}

export type Page<T> = { items: T[]; total: number; page: number; limit: number }

export type ProductRow = {
  id: string
  name: string
  slug: string
  status: ProductStatus
  featured: boolean
  /** Vendido por assinatura mensal (cobrança automática no cartão, um envio por mês). */
  subscription: boolean
  cover: string | null
  priceRange: { minCents: number; maxCents: number }
  stockTotal: number
  variantsCount: number
  lowStock: boolean
  updatedAt: string
}

export type Variant = {
  id: string
  sku: string | null
  options: Record<string, string>
  priceCents: number
  compareAtPriceCents: number | null
  weightGrams: number | null
  stock: number
  reserved: number
  available: number
  minStock: number
  lowStock: boolean
  active: boolean
}

export type ProductOption = { name: string; values: string[] }

export type Product = {
  id: string
  name: string
  slug: string
  description: string
  status: ProductStatus
  featured: boolean
  /** Vendido por assinatura mensal (cobrança automática no cartão, um envio por mês). */
  subscription: boolean
  categoryIds: string[]
  images: { id: string; url: string; alt: string }[]
  options: ProductOption[]
  variants: Variant[]
}

export type Category = { id: string; name: string; slug: string; parentId: string | null; position: number }

export type UploadedImage = { id: string; url: string }

export type VariantPayload = {
  id?: string
  sku?: string | null
  options: Record<string, string>
  priceCents: number
  compareAtPriceCents?: number | null
  weightGrams?: number | null
  stock?: number
  active?: boolean
}

export type ProductPayload = {
  name: string
  description: string
  status: ProductStatus
  featured: boolean
  /** Vendido por assinatura mensal (cobrança automática no cartão, um envio por mês). */
  subscription: boolean
  categoryIds: string[]
  images: { id: string; alt: string }[]
  options: ProductOption[]
  variants: VariantPayload[]
}

export const listProducts = (q: { page: number; search?: string; status?: ProductStatus; limit?: number }) => {
  const p = new URLSearchParams({ page: String(q.page), limit: String(q.limit ?? 20) })
  if (q.search) p.set('search', q.search)
  if (q.status) p.set('status', q.status)
  return api<Page<ProductRow>>(`/products?${p}`)
}

export const getProduct = (id: string) => api<Product>(`/products/${id}`)

export const createProduct = (body: ProductPayload) => changed(api<Product>('/products', { method: 'POST', body }))

export const updateProduct = (id: string, body: ProductPayload) =>
  changed(api<Product>(`/products/${id}`, { method: 'PATCH', body }))

export const archiveProduct = (id: string) => changed(api<void>(`/products/${id}`, { method: 'DELETE' }))

export const listCategories = () => api<Category[]>('/categories')

export const createCategory = (name: string) => api<Category>('/categories', { method: 'POST', body: { name } })

export function uploadImage(file: File) {
  const body = new FormData()
  body.append('file', file)
  return api<UploadedImage>('/uploads/images', { method: 'POST', body })
}
