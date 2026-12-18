import { useEffect, useSyncExternalStore } from 'react'
import { api } from './api.ts'
import type { Page } from './catalog.ts'
import { refreshNotifications } from './notifications.ts'

export type ChatTopic = 'duvida' | 'sugestao' | 'ajuda' | 'pedido'
export type ChatAuthor = 'customer' | 'store' | 'opta'

export const topicOptions: { value: ChatTopic; label: string }[] = [
  { value: 'duvida', label: 'Dúvida' },
  { value: 'ajuda', label: 'Pedido de ajuda' },
  { value: 'sugestao', label: 'Sugestão' },
]

export type Conversation = {
  id: string
  channel: 'customer' | 'support'
  topic: ChatTopic
  topicLabel: string
  subject: string
  status: 'open' | 'closed'
  orderNumber: number | null
  customer: { name: string; email: string } | null
  openedBy: { name: string; email: string } | null
  store: { id: string; name: string; slug: string } | null
  lastMessageAt: string
  lastMessageFrom: ChatAuthor
  lastMessagePreview: string
  messagesCount: number
  unread: number
  createdAt: string
}

export type ChatMessage = { id: string; from: ChatAuthor; authorName: string; text: string; createdAt: string; mine: boolean }
export type Thread = { conversation: Conversation; messages: ChatMessage[] }
export type Unread = { customers?: number; support: number; total: number }
export type Inbox = Page<Conversation> & { unread: Unread }

export type InboxQuery = { caixa?: 'clientes' | 'opta'; status: 'open' | 'closed' | 'all'; busca: string; page: number }

/** Painel da loja (`/chat`) ou da Opta (`/admin/chat`). */
const base = (admin: boolean) => (admin ? '/admin/chat' : '/chat')

export function listConversations(admin: boolean, q: InboxQuery) {
  const p = new URLSearchParams({ status: q.status, page: String(q.page) })
  if (q.caixa && !admin) p.set('caixa', q.caixa)
  if (q.busca) p.set('busca', q.busca)
  return api<Inbox>(`${base(admin)}?${p}`)
}

export async function getThread(admin: boolean, id: string) {
  const t = await api<Thread>(`${base(admin)}/${id}`)
  // Abrir a conversa zera as não lidas: o número do menu e o sino acompanham.
  void refreshChatUnread(admin)
  if (!admin) void refreshNotifications()
  return t
}

export function sendMessage(admin: boolean, id: string, text: string) {
  return api<Thread>(`${base(admin)}/${id}/messages`, { method: 'POST', body: { text } })
}

export function setConversationStatus(admin: boolean, id: string, status: 'open' | 'closed') {
  return api<Thread>(`${base(admin)}/${id}/${status === 'closed' ? 'close' : 'reopen'}`, { method: 'POST' })
}

/** A loja abre uma conversa com a Opta. */
export function startSupport(body: { topic: ChatTopic; subject: string; text: string }) {
  return api<Thread>('/chat', { method: 'POST', body })
}

// ---------- Não lidas (número no menu) ----------

let unread: Unread | null = null
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

export function refreshChatUnread(admin: boolean) {
  loading ??= api<Unread>(`${base(admin)}/unread`)
    .then((u) => {
      unread = u
      for (const fn of listeners) fn()
    })
    .catch(() => {})
    .finally(() => {
      loading = null
    })
  return loading
}

/** Conversas com mensagem não vista; recarrega quando `key` muda e a cada minuto. */
export function useChatUnread(admin: boolean, key?: string) {
  useEffect(() => {
    void refreshChatUnread(admin)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshChatUnread(admin)
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [admin, key])
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => unread,
  )
}

// ---------- Datas ----------

const TZ = 'America/Sao_Paulo'
const dayKey = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: TZ })

/** Lista: "10:42" hoje, "ontem", "12 dez" no ano, "12/12/2025" antes. */
export function shortWhen(iso: string, now = new Date()) {
  const d = new Date(iso)
  if (dayKey(d) === dayKey(now)) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TZ })
  const yesterday = new Date(now.getTime() - 86_400_000)
  if (dayKey(d) === dayKey(yesterday)) return 'ontem'
  const sameYear = d.toLocaleDateString('pt-BR', { year: 'numeric', timeZone: TZ }) === now.toLocaleDateString('pt-BR', { year: 'numeric', timeZone: TZ })
  return sameYear
    ? d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', timeZone: TZ }).replace('.', '')
    : d.toLocaleDateString('pt-BR', { timeZone: TZ })
}

/** Separador de dia na conversa: "Hoje", "Ontem", "segunda-feira, 14 de dezembro". */
export function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso)
  if (dayKey(d) === dayKey(now)) return 'Hoje'
  if (dayKey(d) === dayKey(new Date(now.getTime() - 86_400_000))) return 'Ontem'
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ })
}

export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TZ })
export const sameDay = (a: string, b: string) => dayKey(new Date(a)) === dayKey(new Date(b))
