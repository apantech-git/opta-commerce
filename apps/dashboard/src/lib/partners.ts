import { api } from './api.ts'
import type { CouponState, CouponType } from './coupons.ts'
import type { OrderStatus } from './orders.ts'

/** Parceiros que divulgam cupons da loja (espelham a API). */

export type PartnerKind = 'store' | 'creator' | 'company'

export const partnerKindLabel: Record<PartnerKind, string> = {
  store: 'Loja parceira',
  creator: 'Influenciador(a)',
  company: 'Empresa',
}

export type PartnerFields = {
  name: string
  kind: PartnerKind
  contactName: string
  email: string
  phone: string
  document: string
  pixKey: string
  /** Centésimos de por cento: 1000 = 10%. */
  commissionBps: number
  notes: string
  active: boolean
}

export type PartnerRow = PartnerFields & {
  id: string
  createdAt: string
  stats: { orders: number; revenueCents: number; discountCents: number; commissionCents: number }
  paidCents: number
  balanceCents: number
}

export type PartnerListItem = PartnerRow & { coupons: string[] }

export type Partner = PartnerRow & {
  coupons: { id: string; code: string; type: CouponType; value: number; usedCount: number; state: CouponState }[]
}

export type PartnerSummary = { active: number; orders: number; revenueCents: number; paidCents: number; balanceCents: number }

export type StatementEntry =
  | {
      kind: 'sale'
      id: string
      at: string
      counts: boolean
      order: { id: string; number: number; status: OrderStatus; customer: string; couponCode: string; totalCents: number; discountCents: number }
      amountCents: number
      balanceCents: number
    }
  | { kind: 'payout'; id: string; at: string; counts: true; note: string; user: string; amountCents: number; balanceCents: number }

export const listPartners = () => api<{ items: PartnerListItem[]; summary: PartnerSummary }>('/partners')
export const getPartner = (id: string) => api<Partner>(`/partners/${id}`)
export const getStatement = (id: string) => api<{ balanceCents: number; entries: StatementEntry[] }>(`/partners/${id}/statement`)
export const createPartner = (body: PartnerFields) => api<PartnerRow>('/partners', { method: 'POST', body })
export const updatePartner = (id: string, body: Partial<PartnerFields>) => api<Partner>(`/partners/${id}`, { method: 'PATCH', body })
export const deletePartner = (id: string) => api<void>(`/partners/${id}`, { method: 'DELETE' })
export const addPayout = (id: string, body: { amountCents: number; paidAt?: string; note: string }) =>
  api<Partner>(`/partners/${id}/payouts`, { method: 'POST', body })
export const deletePayout = (id: string, payoutId: string) => api<void>(`/partners/${id}/payouts/${payoutId}`, { method: 'DELETE' })

/** 1000 -> "10%", 750 -> "7,5%". */
export const percentLabel = (bps: number) => `${(bps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`

/** CPF ou CNPJ formatado. */
export function formatDocument(d: string) {
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
  return d
}
