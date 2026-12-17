import { api } from './api.ts'
import { changed } from './notifications.ts'
import type { Page } from './catalog.ts'

/** Saldos, ajustes e histórico de estoque (espelham a API). */

export type StockRow = {
  variantId: string
  productId: string
  productName: string
  cover: string | null
  variantLabel: string
  sku: string | null
  stock: number
  reserved: number
  available: number
  minStock: number
  lowStock: boolean
}

export type MovementType = 'initial' | 'in' | 'out' | 'set' | 'sale' | 'reserve' | 'release' | 'cancel'
export type Reason = 'compra' | 'perda' | 'devolucao' | 'inventario' | 'outro'
export type AdjustType = 'in' | 'out' | 'set'

export type Movement = {
  id: string
  at: string
  variantId: string
  productId: string
  productName: string
  variantLabel: string
  type: MovementType
  delta: number
  balanceAfter: number
  reason: Reason | null
  note: string
  user: { id: string; name: string } | null
  orderId: string | null
}

export const movementLabel: Record<MovementType, string> = {
  initial: 'Saldo inicial',
  in: 'Entrada',
  out: 'Saída',
  set: 'Contagem',
  sale: 'Venda',
  reserve: 'Reserva',
  release: 'Reserva liberada',
  cancel: 'Pedido cancelado',
}

export const reasonLabel: Record<Reason, string> = {
  compra: 'Compra ou reposição',
  devolucao: 'Devolução de cliente',
  perda: 'Perda ou avaria',
  inventario: 'Contagem (inventário)',
  outro: 'Outro',
}

/** Motivos que fazem sentido para cada tipo de ajuste (o primeiro é o padrão). */
export const reasonsFor: Record<AdjustType, Reason[]> = {
  in: ['compra', 'devolucao', 'outro'],
  out: ['perda', 'outro'],
  set: ['inventario', 'outro'],
}

export function listStock(q: { page: number; search?: string; low?: boolean; limit?: number }) {
  const p = new URLSearchParams({ page: String(q.page), limit: String(q.limit ?? 25) })
  if (q.search) p.set('search', q.search)
  if (q.low) p.set('low', 'true')
  return api<Page<StockRow>>(`/stock?${p}`)
}

export function listMovements(q: { page: number; variantId?: string; limit?: number }) {
  const p = new URLSearchParams({ page: String(q.page), limit: String(q.limit ?? 25) })
  if (q.variantId) p.set('variantId', q.variantId)
  return api<Page<Movement>>(`/stock/movements?${p}`)
}

export type AdjustResult = { stock: number; reserved: number; available: number; minStock: number; lowStock: boolean }

export const adjustStock = (body: { variantId: string; type: AdjustType; quantity: number; reason: Reason; note: string }) =>
  changed(api<AdjustResult>('/stock/adjustments', { method: 'POST', body }))

export const setMinStock = (variantId: string, minStock: number) =>
  changed(api<AdjustResult>(`/stock/${variantId}`, { method: 'PATCH', body: { minStock } }))

export type StockSummary = { variants: number; units: number; reserved: number; valueCents: number; low: number; out: number }
export const stockSummary = () => api<StockSummary>('/stock/summary')
