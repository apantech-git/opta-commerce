import type { TemplateId } from '@opta/shared';
import type { ReactNode } from 'react';
import type { StorefrontData, StoreProduct, StoreShell } from '@/lib/storefront';
import { AtCard, AtelierHome, AtFooter, AtHeader } from './Atelier';
import { EdCard, EdFooter, EdHeader, EditorialHome } from './Editorial';
import { CookieConsent } from '@/store/CookieConsent';
import { Intro } from './Intro';
import { ImCard, ImFooter, ImpactoHome, ImTop } from './Impacto';
import { MercadoHome, MkCard, MkFooter, MkHeader } from './Mercado';
import { themeVars } from './parts';
import { VitrineHome, VtCard, VtFooter, VtHeader } from './Vitrine';

/** Onde o cliente está, para o cabeçalho marcar o item certo e manter a busca. */
export type NavState = { current?: string; query?: string };

type Theme = {
  /** Classe de escopo do CSS do modelo. */
  scope: string;
  Home: (p: { data: StorefrontData }) => ReactNode;
  Header: (p: { shell: StoreShell } & NavState) => ReactNode;
  Footer: (p: { shell: StoreShell }) => ReactNode;
  Card: (p: { p: StoreProduct; slug: string }) => ReactNode;
};

const THEMES: Record<TemplateId, Theme> = {
  editorial: { scope: 'ed', Home: EditorialHome, Header: EdHeader, Footer: EdFooter, Card: EdCard },
  impacto: { scope: 'im', Home: ImpactoHome, Header: ImTop, Footer: ImFooter, Card: ImCard },
  vitrine: { scope: 'vt', Home: VitrineHome, Header: VtHeader, Footer: VtFooter, Card: VtCard },
  atelier: { scope: 'at', Home: AtelierHome, Header: AtHeader, Footer: AtFooter, Card: AtCard },
  mercado: { scope: 'mk', Home: MercadoHome, Header: MkHeader, Footer: MkFooter, Card: MkCard },
};

export const themeOf = (shell: StoreShell) => THEMES[shell.appearance.template] ?? THEMES.editorial;

/** Página inicial da loja no modelo escolhido, com as cores dela. `intro={false}` na prévia do painel. */
export function StoreHome({ data, intro = true }: { data: StorefrontData; intro?: boolean }) {
  const { Home } = themeOf(data);
  return (
    <div className={`theme theme-${data.appearance.template}`} style={themeVars(data.appearance.colors)}>
      {intro && <Intro name={data.store.name} appearance={data.appearance} />}
      <Home data={data} />
      {intro && <CookieConsent slug={data.store.slug} tracking={data.tracking ?? null} />}
    </div>
  );
}

/** Páginas internas (catálogo, produto, sacola): cabeçalho e rodapé do modelo em volta do conteúdo. */
export function StoreFrame({ shell, nav, intro = true, children }: { shell: StoreShell; nav?: NavState; intro?: boolean; children: ReactNode }) {
  const { scope, Header, Footer } = themeOf(shell);
  return (
    <div className={`theme theme-${shell.appearance.template}`} style={themeVars(shell.appearance.colors)}>
      {intro && <Intro name={shell.store.name} appearance={shell.appearance} />}
      <div className={`${scope} frame`}>
        <Header shell={shell} {...nav} />
        <main className="sp wrap">{children}</main>
        <Footer shell={shell} />
      </div>
      <CookieConsent slug={shell.store.slug} tracking={shell.tracking ?? null} />
    </div>
  );
}
