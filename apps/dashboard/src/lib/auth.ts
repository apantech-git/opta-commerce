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

/** Sessão da administração da plataforma (equipe da Opta): sem loja. */
export type PlatformSession = { user: Session['user']; platform: true }

/** Qualquer sessão: da loja ou da plataforma. */
export type AnySession = Session | PlatformSession

export const isPlatform = (s: AnySession | null): s is PlatformSession => !!s && 'platform' in s && s.platform === true

type LoginResponse = AnySession & { accessToken: string; expiresIn: number }

export class LoginError extends Error {}

let session: AnySession | null = null
let restored: Promise<AnySession | null> | null = null
const listeners = new Set<() => void>()

function setSession(next: AnySession | null) {
  session = next
  for (const fn of listeners) fn()
}

handleSessionLost(() => {
  setAccessToken(null)
  setSession(null)
  if (!location.pathname.startsWith('/entrar')) location.assign('/entrar')
})

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** Sessão da loja (as telas da loja). Na administração da plataforma, `null`. */
export function useSession(): Session | null {
  return useSyncExternalStore(subscribe, () => (isPlatform(session) ? null : session))
}

/** Sessão da administração da plataforma; numa loja, `null`. */
export function usePlatformSession(): PlatformSession | null {
  return useSyncExternalStore(subscribe, () => (isPlatform(session) ? session : null))
}

/** Quem está logado, onde quer que esteja (Minha conta serve aos dois). */
export function useAnySession(): AnySession | null {
  return useSyncExternalStore(subscribe, () => session)
}

/**
 * Sessão atual. Na primeira chamada tenta reabrir pelo cookie de renovação
 * (página recarregada, nova aba); depois só devolve o que está em memória.
 */
export function ensureSession(): Promise<AnySession | null> {
  if (session) return Promise.resolve(session)
  restored ??= (async () => {
    if (!(await refreshAccess())) return null
    try {
      setSession(await api<AnySession>('/auth/me', { retry: false }))
    } catch {
      setAccessToken(null)
    }
    return session
  })().finally(() => {
    restored = null
  })
  return restored
}

export async function login(email: string, password: string, remember: boolean): Promise<AnySession> {
  try {
    const { accessToken, expiresIn: _expiresIn, ...me } = await api<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { email, password, remember },
    })
    setAccessToken(accessToken)
    setSession(me)
    return me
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
  setSession(await api<AnySession>('/auth/me'))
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
  setSession(await api<AnySession>('/me', { method: 'PATCH', body: { name } }))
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
