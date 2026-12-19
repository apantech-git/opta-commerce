import { api } from './api.ts'
import { changed } from './notifications.ts'

/** Redes sociais da loja (por enquanto, Instagram). Espelha a API. */

export type SocialAccount = {
  provider: 'instagram'
  username: string
  name: string
  pictureUrl: string | null
  followersCount: number
  followsCount: number
  mediaCount: number
  status: 'active' | 'expired'
  connectedAt: string
  syncedAt: string | null
  canModerate: boolean
}

export type SocialStatus = { available: boolean; demo: boolean; account: SocialAccount | null }

/** Totais do período (null: a Meta não mandou, por exemplo em conta com menos de 100 seguidores). */
export type IgTotals = {
  reach: number | null
  views: number | null
  accountsEngaged: number | null
  totalInteractions: number | null
  likes: number | null
  comments: number | null
  saves: number | null
  shares: number | null
  profileViews: number | null
  linkTaps: number | null
  follows: number | null
  unfollows: number | null
}

export type DayValue = { date: string; value: number }

export type SocialOverview = {
  days: 7 | 30
  since: string
  until: string
  followers: { count: number; change: number | null; series: DayValue[] }
  totals: IgTotals
  previous: IgTotals
  reachByDay: DayValue[]
}

export type IgPost = {
  id: string
  kind: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM'
  reel: boolean
  caption: string
  image: string | null
  permalink: string
  timestamp: string
  likes: number | null
  comments: number
  insights: { reach: number | null; views: number | null; saves: number | null; shares: number | null; totalInteractions: number | null } | null
}

export type IgReply = { id: string; text: string; username: string; timestamp: string; likes: number; hidden: boolean }
export type IgComment = IgReply & { replies: IgReply[] }

const base = '/social/instagram'

export const getSocial = () => api<SocialStatus>(base)
export const connectInstagram = () => api<{ url: string }>(`${base}/connect`, { method: 'POST' })
export const disconnectInstagram = () => changed(api(base, { method: 'DELETE' }))
export const getOverview = (days: 7 | 30) => api<SocialOverview>(`${base}/overview?days=${days}`)
export const listPosts = (after?: string) =>
  api<{ items: IgPost[]; next: string | null }>(`${base}/media${after ? `?after=${encodeURIComponent(after)}` : ''}`)
export const listComments = (mediaId: string) => api<{ items: IgComment[] }>(`${base}/media/${encodeURIComponent(mediaId)}/comments`)
export const replyComment = (id: string, message: string) =>
  api<{ id: string }>(`${base}/comments/${encodeURIComponent(id)}/replies`, { method: 'POST', body: { message } })
export const hideComment = (id: string, hidden: boolean) =>
  api<{ hidden: boolean }>(`${base}/comments/${encodeURIComponent(id)}/hide`, { method: 'POST', body: { hidden } })
export const deleteComment = (id: string) => api(`${base}/comments/${encodeURIComponent(id)}`, { method: 'DELETE' })

/** Por que a conexão falhou (vem no endereço, na volta do Instagram). */
export const connectError: Record<string, string> = {
  expirou: 'A autorização demorou demais ou veio de outra aba. Tente conectar de novo.',
  negado: 'A conexão foi cancelada no Instagram. Nada foi alterado.',
  pessoal: 'Essa é uma conta pessoal. Mude para conta profissional (comercial ou de criador) no app do Instagram e conecte de novo.',
  'outra-loja': 'Essa conta do Instagram já está conectada a outra loja na Opta.',
  falhou: 'O Instagram não respondeu como esperado. Tente de novo em alguns minutos.',
}

/** Variação contra o período anterior, em %, ou null quando não dá para comparar. */
export function delta(now: number | null, before: number | null): number | null {
  if (now == null || before == null || before <= 0) return null
  return Math.round(((now - before) / before) * 100)
}
