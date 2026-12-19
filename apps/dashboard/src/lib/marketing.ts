import { api } from './api.ts'

/** Google Analytics 4 e Pixel da Meta na loja virtual (a chave secreta nunca volta da API). */
export type Marketing = { ga4Id: string | null; ga4SecretSet: boolean; metaPixelId: string | null }

/** `ga4Secret` ausente mantém a chave guardada; `''` apaga. */
export type MarketingUpdate = { ga4Id?: string; ga4Secret?: string; metaPixelId?: string }

export const getMarketing = () => api<Marketing>('/store/marketing')
export const saveMarketing = (body: MarketingUpdate) => api<Marketing>('/store/marketing', { method: 'PUT', body })
