import { type CSSProperties, useEffect, useState } from 'react'

/** Índice para a entrada escalonada (`.reveal` usa a variável --i). */
export function stagger(i: number, extra?: Record<string, string | number>): CSSProperties {
  return { '--i': i, ...extra } as CSSProperties
}

/** Anima um número de 0 até `target` (ease-out), respeitando quem pede menos movimento. */
export function useCountUp(target: number, duration = 1100, delay = 150) {
  const [reduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [value, setValue] = useState(0)

  useEffect(() => {
    if (reduced) return
    let frame = 0
    const start = performance.now() + delay
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / duration))
      const eased = 1 - Math.pow(1 - t, 4)
      setValue(target * eased)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration, delay, reduced])

  return reduced ? target : value
}
