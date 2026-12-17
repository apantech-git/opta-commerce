import { type Appearance, type ResolvedAppearance, storeHost } from '@opta/shared'
import { api } from './api.ts'
import { changed } from './notifications.ts'

/** Aparência da loja como o painel recebe: `saved` diz se o lojista já salvou alguma vez. */
export type StoreAppearance = ResolvedAppearance & { saved: boolean }

export const getAppearance = () => api<StoreAppearance>('/store/appearance')

export function saveAppearance(a: Appearance) {
  const body: Appearance = {
    template: a.template,
    logoImageId: a.logoImageId,
    bannerImageId: a.bannerImageId,
    colors: a.colors,
    texts: a.texts,
    intro: a.intro,
  }
  return changed(api<StoreAppearance>('/store/appearance', { method: 'PUT', body }))
}

export type PreviewPage = 'intro' | 'inicio' | 'catalogo' | 'produto'

/** Endereço da prévia ao vivo (a loja renderiza a aparência que o painel manda). */
export function previewUrl(slug: string, page: PreviewPage = 'inicio') {
  const q = page === 'inicio' ? '' : `pagina=${page}`
  return import.meta.env.DEV
    ? `http://localhost:3000/previa?loja=${slug}${q ? `&${q}` : ''}`
    : `https://${storeHost(slug)}/previa${q ? `?${q}` : ''}`
}
