import { useSyncExternalStore } from 'react'

/** Avisos curtos que sobem do rodapé ("Produto salvo", "Estoque ajustado"). */

export type Toast = { id: number; text: string; leaving?: boolean }

let toasts: Toast[] = []
let seq = 0
const listeners = new Set<() => void>()

function set(next: Toast[]) {
  toasts = next
  for (const fn of listeners) fn()
}

const LEAVE_MS = 260

export function dismiss(id: number) {
  set(toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)))
  setTimeout(() => set(toasts.filter((t) => t.id !== id)), LEAVE_MS)
}

/** Mostra um aviso por alguns segundos. No máximo três ficam na tela. */
export function toast(text: string, ms = 3200) {
  const id = ++seq
  set([...toasts.slice(-2), { id, text }])
  setTimeout(() => dismiss(id), ms)
}

export function useToasts() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => toasts,
  )
}
