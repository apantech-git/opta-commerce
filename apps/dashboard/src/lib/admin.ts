import { api, apiFile } from './api.ts'
import type { Page } from './catalog.ts'
import type { Address, OrderStatus, PaymentMethod } from './orders.ts'
import type { Role } from './auth.ts'

/** Administração da plataforma (equipe da Opta): todas as lojas parceiras. */

export type PaymentsState = 'none' | 'review' | 'rejected' | 'approved'
export type AttentionKind = 'suspended' | 'payments-rejected' | 'ship-late' | 'payments-review' | 'setup-stale'
export type Attention = { kind: AttentionKind; title: string; body: string }

export type StoreRow = {
  id: string
  name: string
  slug: string
  status: 'live' | 'suspended'
  createdAt: string
  owner: { name: string; email: string } | null
  members: number
  payments: PaymentsState
  setup: { done: number; total: number }
  products: number
  customers: number
  accounts: number
  orders30: number
  gmv30Cents: number
  fee30Cents: number
  ordersCount: number
  gmvCents: number
  feeCents: number
  lastOrderAt: string | null
  toShip: number
  oldestToShipAt: string | null
  attention: Attention[]
}

export type AdminOverview = {
  stores: {
    total: number
    live: number
    suspended: number
    new30: number
    paymentsApproved: number
    setupDone: number
    selling: number
  }
  sales: {
    gmv30Cents: number
    fee30Cents: number
    orders30: number
    prevGmv30Cents: number
    prevFee30Cents: number
    prevOrders30: number
    gmvCents: number
    feeCents: number
    ordersCount: number
    toShip: number
  }
  customers: { total: number; accounts: number }
  days: { date: string; cents: number; orders: number; feeCents: number }[]
  attention: (Attention & { store: { id: string; name: string; slug: string } })[]
  top: { id: string; name: string; slug: string; gmv30Cents: number; fee30Cents: number; orders30: number }[]
  newest: {
    id: string
    name: string
    slug: string
    createdAt: string
    owner: { name: string; email: string } | null
    setup: { done: number; total: number }
    payments: PaymentsState
  }[]
}

export type SetupStep = { key: string; label: string; done: boolean }

/** Situação de cada item que o Asaas analisa (APPROVED, PENDING, AWAITING_APPROVAL, REJECTED...). */
export type AsaasStatus = { commercialInfo?: string; bankAccountInfo?: string; documentation?: string; general?: string }

export type AdminStoreDetail = {
  store: {
    id: string
    name: string
    slug: string
    previousSlugs: string[]
    status: 'live' | 'suspended'
    createdAt: string
    legalName: string
    documentType: 'cpf' | 'cnpj' | null
    document: string
    email: string
    phone: string
    whatsapp: string
    address: Address | null
    template: string | null
    suspension: { at?: string; reason?: string; by?: string; reactivatedAt?: string } | null
  }
  team: { userId: string; name: string; email: string; role: Role; since: string }[]
  setup: SetupStep[]
  profileMissing: string[]
  payments: {
    state: PaymentsState
    accountId: string | null
    status: AsaasStatus | null
    activatedAt: string | null
    checkedAt: string | null
  }
  metrics: StoreRow
  months: { month: string; cents: number; orders: number; feeCents: number }[]
  recentOrders: {
    id: string
    number: number
    status: OrderStatus
    totalCents: number
    platformFeeCents: number
    placedAt: string
    payment: { method: PaymentMethod; installments: number }
    customerName: string
  }[]
}

export type StoreFilter = 'all' | 'live' | 'attention' | 'setup' | 'selling' | 'suspended'
export type StoreSort = 'recent' | 'gmv' | 'orders' | 'name' | 'setup'

export const adminOverview = () => api<AdminOverview>('/admin/overview')

export function listStores(q: { page: number; search?: string; status: StoreFilter; sort: StoreSort; limit?: number }) {
  const p = new URLSearchParams({ page: String(q.page), status: q.status, sort: q.sort, limit: String(q.limit ?? 20) })
  if (q.search) p.set('search', q.search)
  return api<Page<StoreRow>>(`/admin/stores?${p}`)
}

export const getStoreDetail = (id: string) => api<AdminStoreDetail>(`/admin/stores/${id}`)
export const suspendStore = (id: string, reason: string) =>
  api<AdminStoreDetail>(`/admin/stores/${id}/suspend`, { method: 'POST', body: { reason } })
export const reactivateStore = (id: string) => api<AdminStoreDetail>(`/admin/stores/${id}/reactivate`, { method: 'POST' })

export const paymentsLabel: Record<PaymentsState, string> = {
  none: 'Não ativada',
  review: 'Em análise',
  rejected: 'Recusada',
  approved: 'Aprovada',
}

export const paymentsChip: Record<PaymentsState, string> = {
  none: 'chip chip-dashed',
  review: 'chip chip-outline',
  rejected: 'chip chip-outline chip-alert',
  approved: 'chip chip-solid',
}

export const asaasItemLabel: Record<keyof AsaasStatus, string> = {
  commercialInfo: 'Dados comerciais',
  bankAccountInfo: 'Conta bancária',
  documentation: 'Documentos',
  general: 'Situação geral',
}

export function asaasStatusLabel(s: string | undefined) {
  if (s === 'APPROVED') return 'Aprovado'
  if (s === 'REJECTED') return 'Recusado'
  if (s === 'AWAITING_APPROVAL') return 'Aguardando'
  if (s === 'PENDING' || !s) return 'Pendente'
  return s
}

/** Variação contra o período anterior, em %; sem base, `null`. */
export function delta(now: number, before: number) {
  if (!before) return null
  return Math.round(((now - before) / before) * 1000) / 10
}

// ---------- Relatórios (Excel) ----------

export type ReportKind = 'completo' | 'lojas' | 'pedidos' | 'itens' | 'clientes' | 'financeiro' | 'entregas'
export type ReportQuery = { from: string; to: string; store?: string }
export type ReportCounts = { stores: number; orders: number; items: number; customers: number; deliveries: number; months: number }

const reportParams = (q: ReportQuery) => {
  const p = new URLSearchParams({ from: q.from, to: q.to })
  if (q.store) p.set('store', q.store)
  return p
}

export const reportCounts = (q: ReportQuery) => api<ReportCounts>(`/admin/reports/counts?${reportParams(q)}`)

/** Gera a planilha na API e salva no computador. */
export async function downloadReport(kind: ReportKind, q: ReportQuery) {
  const { blob, filename } = await apiFile(`/admin/reports/${kind}?${reportParams(q)}`)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return filename
}
