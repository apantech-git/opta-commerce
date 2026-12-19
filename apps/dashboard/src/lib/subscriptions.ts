import { api } from './api.ts'
import type { Page } from './catalog.ts'
import { changed } from './notifications.ts'
import type { Address, OrderStatus } from './orders.ts'

/** Assinaturas mensais de produto (espelham a API). */

export type SubscriptionStatus = 'active' | 'past_due' | 'canceled'

export const subscriptionStatusLabel: Record<SubscriptionStatus, string> = {
  active: 'Ativa',
  past_due: 'Cobrança recusada',
  canceled: 'Cancelada',
}

export const subscriptionStatusChip: Record<SubscriptionStatus, string> = {
  active: 'chip chip-solid',
  past_due: 'chip chip-outline chip-alert',
  canceled: 'chip chip-struck',
}

export const canceledByLabel = { customer: 'pelo cliente, no site', store: 'pela loja', gateway: 'no Asaas' } as const

export type SubscriptionRow = {
  id: string
  status: SubscriptionStatus
  customer: { id: string; name: string; email: string }
  product: { id: string; name: string; variantLabel: string; image: string | null }
  totalCents: number
  cyclesPaid: number
  nextChargeDate: string | null
  startedAt: string | null
  canceledAt: string | null
  canceledBy: keyof typeof canceledByLabel | null
  city: string
}

export type SubscriptionDetail = SubscriptionRow & {
  customer: { id: string; name: string; email: string; phone: string; document: string }
  shipping: { address: Address; carrier: string; service: string; deadlineDays: number | null }
  priceCents: number
  shippingCents: number
  card: { brand: string; last4: string }
  cancelReason: string
  cycles: {
    cycle: number
    dueDate: string
    paidAt: string | null
    order: { id: string; number: number; status: OrderStatus; trackingCode: string | null } | null
  }[]
}

export type SubscriptionSummary = { active: number; pastDue: number; canceled: number; monthlyCents: number }

export function listSubscriptions(q: { page: number; status?: SubscriptionStatus; search?: string; limit?: number }) {
  const p = new URLSearchParams({ page: String(q.page), limit: String(q.limit ?? 25) })
  if (q.status) p.set('status', q.status)
  if (q.search) p.set('search', q.search)
  return api<Page<SubscriptionRow>>(`/subscriptions?${p}`)
}

export const subscriptionSummary = () => api<SubscriptionSummary>('/subscriptions/summary')
export const getSubscription = (id: string) => api<SubscriptionDetail>(`/subscriptions/${id}`)

export function cancelSubscription(id: string, reason: string) {
  return changed(api<SubscriptionDetail>(`/subscriptions/${id}/cancel`, { method: 'POST', body: { reason } }))
}

/** "18/01/2027" a partir de AAAA-MM-DD (sem passar por fuso). */
export const dayLabel = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—')
