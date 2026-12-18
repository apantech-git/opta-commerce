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

// ---------- Lidos (por loja, neste navegador) ----------

// Mesma chave de antes: o que a pessoa já tinha visto continua lido.
const readKey = (storeId: string) => `opta-avisos-vistos:${storeId}`
let readCache: { storeId: string; ids: Set<string> } | null = null
let readVersion = 0

/** Avisos marcados como lidos nesta loja, neste navegador. */
function readOf(storeId: string): Set<string> {
  if (readCache?.storeId === storeId) return readCache.ids
  let ids: string[] = []
  try {
    ids = JSON.parse(localStorage.getItem(readKey(storeId)) ?? '[]') as string[]
  } catch {
    ids = []
  }
  readCache = { storeId, ids: new Set(ids) }
  return readCache.ids
}

function saveRead(storeId: string, ids: Set<string>) {
  // Guarda só os avisos que ainda existem: o id muda quando o conteúdo muda.
  const current = new Set(notices?.items.map((n) => n.id) ?? [])
  const kept = notices ? new Set([...ids].filter((id) => current.has(id))) : ids
  readCache = { storeId, ids: kept }
  readVersion += 1
  try {
    localStorage.setItem(readKey(storeId), JSON.stringify([...kept]))
  } catch {
    // Sem armazenamento: vale até recarregar a página.
  }
  emit()
}

/** Marca como lidos os avisos indicados (sem lista: todos os atuais). */
export function markRead(storeId: string, ids?: string[]) {
  const next = new Set(readOf(storeId))
  for (const id of ids ?? notices?.items.map((n) => n.id) ?? []) next.add(id)
  saveRead(storeId, next)
}

/** Volta o aviso para "não lido". */
export function markUnread(storeId: string, id: string) {
  const next = new Set(readOf(storeId))
  next.delete(id)
  saveRead(storeId, next)
}

type Snapshot = { notices: Notices | null; read: Set<string>; unread: number; storeId: string; version: number }
let snapshot: Snapshot | null = null

function read(storeId: string): Snapshot {
  const ids = readOf(storeId)
  if (snapshot?.notices !== notices || snapshot.storeId !== storeId || snapshot.version !== readVersion) {
    const unread = notices ? notices.items.filter((n) => !ids.has(n.id)).length : 0
    snapshot = { notices, read: ids, unread, storeId, version: readVersion }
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
