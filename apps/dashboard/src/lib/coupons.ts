import { formatBRL } from '@opta/shared'
import { api } from './api.ts'

/** Cupons de desconto (espelham a API). */

export type CouponType = 'percent' | 'fixed' | 'free_shipping'
export type CouponState = 'active' | 'scheduled' | 'paused' | 'expired' | 'exhausted'

export type CouponFields = {
  code: string
  description: string
  type: CouponType
  /** Porcentagem (1 a 100) ou centavos, conforme o tipo. Frete grátis: 0. */
  value: number
  minSubtotalCents: number
  maxUses: number | null
  oncePerCustomer: boolean
  firstOrderOnly: boolean
  startsAt: string | null
  endsAt: string | null
  active: boolean
  /** Parceiro que divulga o cupom e ganha comissão. */
  partnerId: string | null
}

export type Coupon = CouponFields & {
  id: string
  usedCount: number
  state: CouponState
  createdAt: string
  partner: { id: string; name: string } | null
  stats: { orders: number; revenueCents: number; discountCents: number }
}

export type CouponSummary = { active: number; orders: number; revenueCents: number; discountCents: number; share: number }

export const listCoupons = () => api<{ items: Coupon[]; summary: CouponSummary }>('/coupons')
export const createCoupon = (body: CouponFields) => api<Coupon>('/coupons', { method: 'POST', body })
export const updateCoupon = (id: string, body: Partial<CouponFields>) => api<Coupon>(`/coupons/${id}`, { method: 'PATCH', body })
export const deleteCoupon = (id: string) => api<void>(`/coupons/${id}`, { method: 'DELETE' })

export const couponStateLabel: Record<CouponState, string> = {
  active: 'Valendo',
  scheduled: 'Agendado',
  paused: 'Pausado',
  expired: 'Expirado',
  exhausted: 'Esgotado',
}

export const couponStateChip: Record<CouponState, string> = {
  active: 'chip chip-solid',
  scheduled: 'chip chip-dashed',
  paused: 'chip chip-outline',
  expired: 'chip chip-struck',
  exhausted: 'chip chip-soft',
}

export const couponTypeLabel: Record<CouponType, string> = {
  percent: 'de desconto',
  fixed: 'de desconto',
  free_shipping: 'no frete',
}

/** O que o cupom dá, em poucas letras: "10%", "R$ 30", "Grátis". */
export function couponValue(c: Pick<CouponFields, 'type' | 'value'>) {
  if (c.type === 'percent') return `${c.value}%`
  if (c.type === 'fixed') return formatBRL(c.value).replace(/,00$/, '')
  return 'Grátis'
}

// ---------- Datas da validade ----------
// O cupom vale do começo do dia de início ao fim do dia final, no horário de Brasília.

const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
const short = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' })

/** ISO da API -> "2026-12-20" (valor de um campo de data). */
export const isoToDay = (iso: string | null) => (iso ? ymd.format(new Date(iso)) : '')
/** "2026-12-20" -> início ou fim daquele dia em Brasília. */
export const dayToIso = (day: string, edge: 'start' | 'end') =>
  day ? new Date(`${day}T${edge === 'start' ? '00:00:00' : '23:59:59'}-03:00`).toISOString() : null
export const shortDay = (iso: string) => short.format(new Date(iso))

/** "até 20/12", "de 10/12 a 20/12", "a partir de 10/12" ou "" (sem prazo). */
export function validityLabel(c: Pick<CouponFields, 'startsAt' | 'endsAt'>) {
  if (c.startsAt && c.endsAt) return `de ${shortDay(c.startsAt)} a ${shortDay(c.endsAt)}`
  if (c.endsAt) return `até ${shortDay(c.endsAt)}`
  if (c.startsAt) return `a partir de ${shortDay(c.startsAt)}`
  return ''
}

/** Código fácil de ditar: sem 0/O nem 1/I. */
export function randomCode(prefix = '') {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return prefix + Array.from(bytes, (b) => abc[b % abc.length]).join('')
}
