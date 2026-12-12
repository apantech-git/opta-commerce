import { api } from './api.ts'
import type { Page } from './catalog.ts'
import type { OrderStatus, PaymentMethod } from './orders.ts'

/** Financeiro da loja (espelha `/finance`): tudo em centavos, mês "AAAA-MM" no fuso de São Paulo. */

export type MoneyCount = { orders: number; cents: number }

export type FinanceTotals = {
  orders: number
  grossCents: number
  productsCents: number
  shippingCents: number
  discountCents: number
  platformFeeCents: number
  partnerCommissionCents: number
  netCents: number
  avgTicketCents: number
  items: number
  customers: number
  couponOrders: number
  pix: MoneyCount
  card: MoneyCount
  canceled: MoneyCount
  pending: MoneyCount
}

export type FinanceDay = { date: string; future: boolean; orders: number; cents: number; pixCents: number; cardCents: number }
export type FinanceMonth = { month: string; orders: number; cents: number; netCents: number }

export type FinanceOverview = {
  month: string
  current: FinanceTotals
  previous: FinanceTotals
  /** Mês em andamento: `previous` cobre só os mesmos dias do mês anterior. */
  partial: boolean
  days: FinanceDay[]
  /** Faturamento de cada dia do mês anterior, do dia 1 ao último. */
  previousDays: number[]
  year: FinanceMonth[]
  /** Segunda a domingo; `weekday` 1 = segunda, 0 = domingo. */
  week: { weekday: number; orders: number; cents: number }[]
  topProducts: { productId: string; name: string; quantity: number; cents: number }[]
  installments: { installments: number; orders: number; cents: number }[]
  firstMonth: string | null
}

export type SaleRow = {
  id: string
  number: number
  placedAt: string
  paidAt: string | null
  status: OrderStatus
  customer: string
  method: PaymentMethod
  installments: number
  items: number
  subtotalCents: number
  discountCents: number
  shippingCents: number
  totalCents: number
  platformFeeCents: number
  partnerCommissionCents: number
  netCents: number
  couponCode: string
}

export type SalesStatus = 'sold' | 'canceled' | 'pending'
export type SalesSort = 'recent' | 'oldest' | 'highest'

export const getFinance = (month: string) => api<FinanceOverview>(`/finance?month=${month}`)

export function listSales(q: { month: string; page: number; status: SalesStatus; method?: PaymentMethod; sort: SalesSort; all?: boolean }) {
  const p = new URLSearchParams({ month: q.month, page: String(q.page), status: q.status, sort: q.sort })
  if (q.method) p.set('method', q.method)
  if (q.all) p.set('all', 'true')
  return api<Page<SaleRow>>(`/finance/sales?${p}`)
}

// ---------- Meses ----------

const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' })
const monthShort = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })

/** Mês atual em São Paulo. */
export function thisMonth(now = new Date()): string {
  const sp = new Date(now.getTime() - 3 * 3600_000)
  return `${sp.getUTCFullYear()}-${String(sp.getUTCMonth() + 1).padStart(2, '0')}`
}

export function shiftMonth(m: string, delta: number): string {
  const [y, mo] = m.split('-').map(Number)
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

const asDate = (m: string) => new Date(`${m}-01T12:00:00Z`)
export const isMonth = (v: string | null): v is string => !!v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)

/** "dezembro" */
export const monthLabel = (m: string) => monthName.format(asDate(m))
/** "Dezembro de 2026" */
export function monthTitle(m: string) {
  const name = monthLabel(m)
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} de ${m.slice(0, 4)}`
}
/** "dez" ou "dez/25" quando o ano muda. */
export function monthTick(m: string, ref: string) {
  const short = monthShort.format(asDate(m)).replace('.', '')
  return m.slice(0, 4) === ref.slice(0, 4) ? short : `${short}/${m.slice(2, 4)}`
}

export const weekdayShort = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
export const weekdayLong = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

/** Variação percentual com sinal; `null` sem base de comparação. */
export function change(now: number, before: number): number | null {
  if (!before) return null
  return ((now - before) / before) * 100
}

const pctFmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
export const pctLabel = (v: number) => `${pctFmt.format(v)}%`
export const changeLabel = (v: number) => `${v > 0 ? '↑' : v < 0 ? '↓' : ''} ${pctFmt.format(Math.abs(v))}%`.trim()

/** Escala "redonda" para o eixo: devolve o topo e as 4 divisões. */
export function niceScale(max: number): number[] {
  if (max <= 0) return [0, 1, 2, 3, 4]
  const raw = max / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((s) => s >= raw) ?? 10 * pow
  return [0, 1, 2, 3, 4].map((k) => k * step)
}

/** Valor do eixo em reais, compacto: 0 / 500 / 1,5 mil / 12 mil. */
export function axisBRL(cents: number) {
  const v = cents / 100
  if (v >= 1000) return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(v / 1000)} mil`
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(v)
}
