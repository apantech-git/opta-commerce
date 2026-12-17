import { useEffect, useSyncExternalStore } from 'react'
import { api } from './api.ts'

/**
 * Avisos do sino: passos da configuração da loja, pedidos para enviar,
 * estoque para repor e o andamento da conta de pagamento. A API calcula na
 * hora, então um aviso some sozinho quando o lojista resolve o que ele pede.
 */
export type NoticeKind = 'setup' | 'action' | 'info'
export type Notice = { id: string; kind: NoticeKind; title: string; body: string; href: string; cta: string }
export type Notices = { items: Notice[]; setup: { done: number; total: number } | null }

let notices: Notices | null = null
let loading: Promise<void> | null = null
let loadedAt = 0
let loadedFor = ''
let loadingFor = ''
const listeners = new Set<() => void>()
const emit = () => {
  for (const fn of listeners) fn()
}

/** Busca de novo (depois de salvar algo que pode resolver um aviso, ou ao trocar de página). */
export function refreshNotifications(): Promise<void> {
  // Uma busca em andamento para a mesma loja serve; para outra loja, começa outra.
  if (loading && loadingFor === loadedFor) return loading
  const forStore = loadedFor
  loadingFor = forStore
  const request: Promise<void> = api<Notices>('/notifications')
    .then((n) => {
      // Resposta de uma loja que já não é a ativa: descarta.
      if (forStore !== loadedFor) return
      notices = n
      loadedAt = Date.now()
      emit()
    })
    .catch(() => {})
    .finally(() => {
      if (loading === request) loading = null
    })
  loading = request
  return request
}

/** Envolve uma alteração que pode resolver (ou criar) um aviso: ao terminar, os avisos são buscados de novo. */
export async function changed<T>(request: Promise<T>): Promise<T> {
  const res = await request
  loadedAt = 0
  void refreshNotifications()
  return res
}

// ---------- Já vistos (por loja, neste navegador) ----------

const seenKey = (storeId: string) => `opta-avisos-vistos:${storeId}`
let seenCache: { storeId: string; ids: Set<string> } | null = null

/** Avisos já vistos nesta loja, neste navegador. */
export function seenOf(storeId: string): Set<string> {
  if (seenCache?.storeId === storeId) return seenCache.ids
  let ids: string[] = []
  try {
    ids = JSON.parse(localStorage.getItem(seenKey(storeId)) ?? '[]') as string[]
  } catch {
    ids = []
  }
  seenCache = { storeId, ids: new Set(ids) }
  return seenCache.ids
}

/** Marca os avisos atuais como vistos (ao abrir o sino): a bolinha some até chegar algo novo. */
export function markSeen(storeId: string) {
  if (!notices) return
  const ids = notices.items.map((n) => n.id)
  seenCache = { storeId, ids: new Set(ids) }
  try {
    localStorage.setItem(seenKey(storeId), JSON.stringify(ids))
  } catch {
    // Sem armazenamento: a bolinha volta na próxima visita.
  }
  emit()
}

let snapshot: { notices: Notices | null; unseen: number; storeId: string } | null = null

function read(storeId: string) {
  const seen = seenOf(storeId)
  const unseen = notices ? notices.items.filter((n) => !seen.has(n.id)).length : 0
  if (snapshot?.notices !== notices || snapshot.unseen !== unseen || snapshot.storeId !== storeId) {
    snapshot = { notices, unseen, storeId }
  }
  return snapshot
}

/** Avisos da loja ativa; recarrega ao trocar de página (no máximo a cada 15 s). */
export function useNotifications(storeId: string, key: string) {
  useEffect(() => {
    // Outra loja: busca na hora; mesma loja: no máximo a cada 15 s.
    if (storeId !== loadedFor) {
      // Não mostra os avisos da loja anterior enquanto busca os desta.
      if (loadedFor) notices = null
      loadedFor = storeId
      void refreshNotifications()
    } else if (Date.now() - loadedAt > 15_000) {
      void refreshNotifications()
    }
  }, [key, storeId])
  useEffect(() => {
    const onFocus = () => void refreshNotifications()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => read(storeId),
  )
}
