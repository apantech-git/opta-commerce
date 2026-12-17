import { useSyncExternalStore } from 'react'

/**
 * Avisos curtos que sobem do rodapé ("Produto salvo", "Estoque ajustado").
 * Três tons: sucesso (o padrão), erro, quando algo não deu certo e não há um
 * formulário onde mostrar, e informação, para o que não é nem um nem outro.
 */

export type ToastTone = 'success' | 'error' | 'info'
export type Toast = { id: number; text: string; tone: ToastTone; leaving?: boolean }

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

function show(text: string, tone: ToastTone, ms: number) {
  const id = ++seq
  set([...toasts.slice(-2), { id, text, tone }])
  setTimeout(() => dismiss(id), ms)
}

/** Mostra um aviso por alguns segundos. No máximo três ficam na tela. */
export function toast(text: string, ms = 3200) {
  show(text, 'success', ms)
}

/** Algo deu errado: fica um pouco mais na tela, para dar tempo de ler. */
toast.error = (text: string, ms = 5200) => show(text, 'error', ms)
toast.info = (text: string, ms = 3200) => show(text, 'info', ms)

export function useToasts() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => toasts,
  )
}
