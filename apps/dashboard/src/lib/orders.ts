import { useEffect, useSyncExternalStore } from 'react'
import { api } from './api.ts'
import { changed } from './notifications.ts'
import type { Page } from './catalog.ts'

/** Pedidos e clientes (espelham a API). */

export type OrderStatus = 'pending' | 'paid' | 'preparing' | 'shipped' | 'delivered' | 'canceled'
export type PaymentMethod = 'pix' | 'card'

export const orderStatusLabel: Record<OrderStatus, string> = {
  pending: 'Aguardando pagamento',
  paid: 'Pago',
  preparing: 'Em separação',
  shipped: 'Enviado',
  delivered: 'Entregue',
  canceled: 'Cancelado',
}

export const orderStatusChip: Record<OrderStatus, string> = {
  pending: 'chip chip-dashed',
  paid: 'chip chip-solid',
  preparing: 'chip chip-outline',
  shipped: 'chip chip-soft',
  delivered: 'chip chip-ghost',
  canceled: 'chip chip-struck',
}

export const paymentLabel = (p: { method: PaymentMethod; installments: number }) =>
  p.method === 'pix' ? 'Pix' : p.installments > 1 ? `Cartão ${p.installments}x` : 'Cartão à vista'

export type Address = {
  recipient?: string
  zip: string
  street: string
  number: string
  complement?: string
  district: string
  city: string
  state: string
}

export type OrderRow = {
  id: string
  number: number
  placedAt: string
  status: OrderStatus
  customer: { id: string; name: string; email: string }
  itemsCount: number
  firstItem: string
  thumbs: (string | null)[]
  payment: { method: PaymentMethod; installments: number }
  city: string
  totalCents: number
  /** Envio do mês de uma assinatura (null em compra avulsa). */
  subscription: { id: string; cycle: number } | null
}

export type OrderEvent = {
  status: OrderStatus
  at: string
  note: string
  user: { id: string; name: string } | null
}

export type Order = Omit<OrderRow, 'customer' | 'payment'> & {
  customer: { id: string; name: string; email: string; phone: string; document: string }
  items: {
    productId: string
    variantId: string
    name: string
    variantLabel: string
    sku: string | null
    image: string | null
    unitPriceCents: number
    quantity: number
    totalCents: number
    /** Mês de assinatura cobrado sem estoque: repor antes de enviar. */
    backorder: boolean
  }[]
  subtotalCents: number
  shippingCents: number
  discountCents: number
  /** Código do cupom usado na compra, ou vazio. */
  couponCode: string
  platformFeeCents: number
  payment: { method: PaymentMethod; installments: number; paidAt: string | null }
  shipping: {
    address: Address
    carrier: string
    service: string
    deadlineDays: number | null
    trackingCode: string
    shippedAt: string | null
    deliveredAt: string | null
  }
  customerNote: string
  cancelReason: string
  next: OrderStatus[]
  events: OrderEvent[]
}

export type OrderFilter = OrderStatus | 'to_ship'

export function listOrders(q: { page: number; status?: OrderFilter; search?: string; customerId?: string; limit?: number }) {
  const p = new URLSearchParams({ page: String(q.page), limit: String(q.limit ?? 25) })
  if (q.status) p.set('status', q.status)
  if (q.search) p.set('search', q.search)
  if (q.customerId) p.set('customerId', q.customerId)
  return api<Page<OrderRow>>(`/orders?${p}`)
}

export const getOrder = (id: string) => api<Order>(`/orders/${id}`)

export async function changeOrderStatus(
  id: string,
  body: { status: 'preparing' | 'shipped' | 'delivered' | 'canceled'; trackingCode?: string; note?: string },
) {
  const order = await api<Order>(`/orders/${id}/status`, { method: 'POST', body })
  void refreshOrderSummary()
  return changed(Promise.resolve(order))
}

// ---------- Resumo por status (abas e o número no menu) ----------

export type OrderSummary = Record<OrderStatus, number> & { toShip: number; total: number }

let summary: OrderSummary | null = null
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

export function refreshOrderSummary() {
  loading ??= api<OrderSummary>('/orders/summary')
    .then((s) => {
      summary = s
      for (const fn of listeners) fn()
    })
    .catch(() => {})
    .finally(() => {
      loading = null
    })
  return loading
}

/** Resumo compartilhado; recarrega quando `key` muda (ex.: a cada troca de página). */
export function useOrderSummary(key?: string) {
  useEffect(() => {
    void refreshOrderSummary()
  }, [key])
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => summary,
  )
}

// ---------- Clientes ----------

/** Conta do cliente na loja virtual (login). */
export type CustomerAccount = {
  createdAt: string
  providers: ('email' | 'google' | 'facebook')[]
  termsAcceptedAt: string | null
  termsVersion: string | null
  lastLoginAt: string | null
}

export const loginLabel = { email: 'E-mail e senha', google: 'Google', facebook: 'Facebook' } as const

export type CustomerRow = {
  id: string
  name: string
  email: string
  phone: string
  city: string
  ordersCount: number
  totalSpentCents: number
  firstOrderAt: string | null
  lastOrderAt: string | null
  /** Sem conta: comprou sem se cadastrar. */
  account: CustomerAccount | null
}

export type Customer = CustomerRow & {
  document: string
  address: Address | null
  marketingOptIn: boolean
  averageTicketCents: number
  orders: OrderRow[]
}

export type CustomerSort = 'recent' | 'spent' | 'orders' | 'name' | 'signup'
/** Com conta na loja, sem conta, ou todos. */
export type CustomerAccountFilter = 'all' | 'yes' | 'no'

export function listCustomers(q: { page: number; search?: string; sort?: CustomerSort; account?: CustomerAccountFilter; limit?: number }) {
  const p = new URLSearchParams({ page: String(q.page), limit: String(q.limit ?? 25) })
  if (q.search) p.set('search', q.search)
  if (q.sort) p.set('sort', q.sort)
  if (q.account && q.account !== 'all') p.set('account', q.account)
  return api<Page<CustomerRow>>(`/customers?${p}`)
}

export type CustomerSummary = {
  total: number
  returning: number
  newLast30: number
  /** Clientes com conta na loja. */
  accounts: number
  totalSpentCents: number
  averageTicketCents: number
}
export const customerSummary = () => api<CustomerSummary>('/customers/summary')
export const getCustomer = (id: string) => api<Customer>(`/customers/${id}`)

// ---------- Formatos ----------

/** (11) 98888-7777 */
export function formatPhone(d: string) {
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return d
}

export const formatZip = (z: string) => (z.length === 8 ? `${z.slice(0, 5)}-${z.slice(5)}` : z)
export const formatCpf = (c: string) =>
  c.length === 11 ? `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}` : c

/** Link do WhatsApp para um celular brasileiro. */
export const whatsappUrl = (phone: string) => `https://wa.me/55${phone}`

const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const short = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })
const full = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
const fullTime = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

/** "há 12 min", "hoje, 10:14", "ontem, 18:20", "28/11". */
export function whenLabel(iso: string, now = new Date()) {
  const d = new Date(iso)
  const min = Math.round((now.getTime() - d.getTime()) / 60_000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(now) - day(d)) / 86_400_000)
  if (days === 0) return `hoje, ${time.format(d)}`
  if (days === 1) return `ontem, ${time.format(d)}`
  return short.format(d)
}

export const dateLabel = (iso: string) => full.format(new Date(iso))
export const dateTimeLabel = (iso: string) => fullTime.format(new Date(iso))
