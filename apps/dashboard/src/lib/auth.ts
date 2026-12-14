import { storeHost } from '@opta/shared'
import { useSyncExternalStore } from 'react'
import { ApiError, api, handleSessionLost, refreshAccess, setAccessToken } from './api.ts'

/** Login do lojista e sessão atual (quem está logado e em qual loja). */

export type Role = 'owner' | 'staff'

export type Session = {
  user: { id: string; name: string; email: string }
  store: { id: string; name: string; slug: string; status: string }
  role: Role
  stores: { id: string; name: string; slug: string; status: string; role: Role }[]
}

type LoginResponse = Session & { accessToken: string; expiresIn: number }

export class LoginError extends Error {}

let session: Session | null = null
let restored: Promise<Session | null> | null = null
const listeners = new Set<() => void>()

function setSession(next: Session | null) {
  session = next
  for (const fn of listeners) fn()
}

handleSessionLost(() => {
  setAccessToken(null)
  setSession(null)
  if (!location.pathname.startsWith('/entrar')) location.assign('/entrar')
})

export function useSession() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => session,
  )
}

/**
 * Sessão atual. Na primeira chamada tenta reabrir pelo cookie de renovação
 * (página recarregada, nova aba); depois só devolve o que está em memória.
 */
export function ensureSession(): Promise<Session | null> {
  if (session) return Promise.resolve(session)
  restored ??= (async () => {
    if (!(await refreshAccess())) return null
    try {
      setSession(await api<Session>('/auth/me', { retry: false }))
    } catch {
      setAccessToken(null)
    }
    return session
  })().finally(() => {
    restored = null
  })
  return restored
}

export async function login(email: string, password: string, remember: boolean): Promise<void> {
  try {
    const { accessToken, expiresIn: _expiresIn, ...me } = await api<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { email, password, remember },
    })
    setAccessToken(accessToken)
    setSession(me)
  } catch (err) {
    // Credencial errada, limite de tentativas e campos inválidos viram mensagem no formulário.
    if (err instanceof ApiError && [401, 403, 422, 429].includes(err.status)) {
      throw new LoginError(err.message)
    }
    throw err
  }
}

export async function logout() {
  try {
    await api('/auth/logout', { method: 'POST' })
  } finally {
    setAccessToken(null)
    setSession(null)
  }
}

export const roleShort: Record<Role, string> = { owner: 'Dono(a)', staff: 'Equipe' }

export const roleLabel: Record<Role, string> = {
  owner: 'Dono(a) · acesso total',
  staff: 'Equipe',
}

/** Endereço público da loja (subdomínio da plataforma). */
/** Loja no ar; no ambiente local, a loja de desenvolvimento (:3000) com `?loja=`. */
export const storeUrl = (slug: string) =>
  import.meta.env.DEV ? `http://localhost:3000/?loja=${slug}` : `https://${storeHost(slug)}`

/** Recarrega a sessão (depois de mudar algo da loja que ela guarda, como o endereço). */
export async function reloadSession() {
  setSession(await api<Session>('/auth/me'))
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ''

/** Troca o nome exibido; a resposta já traz a sessão atualizada. */
export async function updateName(name: string) {
  setSession(await api<Session>('/me', { method: 'PATCH', body: { name } }))
}

/**
 * Troca a senha. A API encerra as outras sessões (outros aparelhos) e devolve
 * um token novo para esta, então seguimos logados aqui.
 */
export async function changePassword(currentPassword: string, newPassword: string) {
  const { accessToken } = await api<{ accessToken: string }>('/me/password', {
    method: 'POST',
    body: { currentPassword, newPassword },
  })
  setAccessToken(accessToken)
}
