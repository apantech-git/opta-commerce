import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ApiError } from './api.ts'

/** Resultado de uma carga guardado junto da consulta que o gerou (trocar filtro já mostra "carregando"). */
type Loaded<T> = { query: string; data?: T; error?: string } | null

/**
 * Carrega dados da API sempre que `query` muda. Respostas que chegam depois de
 * a consulta mudar são descartadas. `set` troca os dados sem recarregar.
 */
export function useLoad<T>(query: string, load: () => Promise<T>, fallback: string) {
  const [result, setResult] = useState<Loaded<T>>(null)
  const loader = useRef(load)
  useLayoutEffect(() => {
    loader.current = load
  })
  useEffect(() => {
    let alive = true
    loader
      .current()
      .then((data) => alive && setResult({ query, data }))
      .catch((err) => alive && setResult({ query, error: err instanceof ApiError ? err.message : fallback }))
    return () => {
      alive = false
    }
  }, [query, fallback])
  const current = result?.query === query ? result : null
  return { data: current?.data ?? null, error: current?.error ?? '', set: (data: T) => setResult({ query, data }) }
}
