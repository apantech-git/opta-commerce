/**
 * Cliente da API do Opta.
 *
 * O token de acesso (15 min) fica só em memória; o de renovação é um cookie
 * httpOnly que o navegador manda sozinho para `/v1/auth/*`. Quando a API
 * responde 401, renovamos uma vez e repetimos a chamada.
 */

const BASE = import.meta.env.VITE_API_URL ?? '/v1'

/** Erro no formato da API: `{ statusCode, code, message, fields? }`. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fields: Record<string, string>

  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.fields = fields
  }
}

let accessToken: string | null = null
let refreshing: Promise<boolean> | null = null
let onSessionLost: () => void = () => {}

export function setAccessToken(token: string | null) {
  accessToken = token
}

/** Chamado quando a renovação falha: a sessão acabou de vez. */
export function handleSessionLost(fn: () => void) {
  onSessionLost = fn
}

type Options = Omit<RequestInit, 'body'> & { body?: unknown; retry?: boolean }

async function send(path: string, { body, headers, ...init }: Options) {
  const h = new Headers(headers)
  if (accessToken) h.set('Authorization', `Bearer ${accessToken}`)
  const isForm = body instanceof FormData
  if (body !== undefined && !isForm) h.set('Content-Type', 'application/json')
  return fetch(BASE + path, {
    ...init,
    headers: h,
    credentials: 'include',
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  })
}

async function toError(res: Response): Promise<ApiError> {
  const data = await res.json().catch(() => null)
  if (res.status === 429) {
    return new ApiError(429, 'TOO_MANY_REQUESTS', 'Muitas tentativas seguidas. Aguarde alguns minutos.')
  }
  return new ApiError(
    res.status,
    data?.code ?? 'UNKNOWN',
    typeof data?.message === 'string' ? data.message : 'Algo deu errado. Tente de novo.',
    data?.fields,
  )
}

/** Renova o token de acesso pelo cookie. Várias chamadas ao mesmo tempo dividem uma renovação só. */
export function refreshAccess(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await send('/auth/refresh', { method: 'POST' })
      if (!res.ok) {
        accessToken = null
        return false
      }
      accessToken = ((await res.json()) as { accessToken: string }).accessToken
      return true
    } catch {
      return false
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

export async function api<T = unknown>(path: string, options: Options = {}): Promise<T> {
  const { retry = true, ...rest } = options
  let res = await send(path, rest)

  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refreshAccess()) {
      res = await send(path, rest)
    } else {
      onSessionLost()
    }
  }

  if (!res.ok) throw await toError(res)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/** Baixa um arquivo da API (planilha), com a mesma renovação de sessão das outras chamadas. */
export async function apiFile(path: string): Promise<{ blob: Blob; filename: string }> {
  let res = await send(path, {})
  if (res.status === 401) {
    if (await refreshAccess()) res = await send(path, {})
    else onSessionLost()
  }
  if (!res.ok) throw await toError(res)
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'relatorio.xlsx'
  return { blob: await res.blob(), filename }
}
