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

  const toggle = useCallback(() => {
    const next: Theme = current() === 'dark' ? 'light' : 'dark'
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!reduce && document.startViewTransition) {
      document.startViewTransition(() => apply(next))
    } else {
      apply(next)
    }
  }, [])

  return { theme, toggle }
}
