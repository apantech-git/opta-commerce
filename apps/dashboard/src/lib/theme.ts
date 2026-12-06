import { useCallback, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const KEY = 'opta:theme'

function current(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

const listeners = new Set<() => void>()

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // navegação privada sem localStorage: o tema vale só nesta visita
  }
  listeners.forEach((fn) => fn())
}

/** Tema claro/escuro. O valor inicial é aplicado antes da pintura, em index.html. */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, current)

  /**
   * Troca o tema com um círculo que se abre a partir do botão clicado
   * (View Transitions; sem suporte ou com movimento reduzido, troca direto).
   */
  const toggle = useCallback((e?: { currentTarget: EventTarget | null }) => {
    const next: Theme = current() === 'dark' ? 'light' : 'dark'
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce || !document.startViewTransition) return apply(next)

    const root = document.documentElement
    const box = e?.currentTarget instanceof Element ? e.currentTarget.getBoundingClientRect() : null
    const x = box ? box.left + box.width / 2 : innerWidth - 40
    const y = box ? box.top + box.height / 2 : 40
    // Raio até o canto mais distante da tela: o círculo cobre tudo no fim.
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    root.style.setProperty('--vt-x', `${x}px`)
    root.style.setProperty('--vt-y', `${y}px`)
    root.style.setProperty('--vt-r', `${r}px`)
    root.dataset.vt = 'theme'
    const t = document.startViewTransition(() => apply(next))
    t.finished.finally(() => delete root.dataset.vt)
  }, [])

  return { theme, toggle }
}
