'use client';

import type { ResolvedAppearance } from '@opta/shared';
import { useEffect, useState } from 'react';
import type { CatalogData, ProductData, StorefrontData } from '@/lib/storefront';
import { CatalogView } from '@/store/CatalogView';
import { ProductView } from '@/store/ProductView';
import { IntroLoop } from '@/themes/Intro';
import { themeVars } from '@/themes/parts';
import { StoreFrame, StoreHome } from '@/themes/StoreHome';

export type PreviewData =
  | { view: 'home'; data: StorefrontData }
  | { view: 'intro'; data: StorefrontData }
  | { view: 'catalog'; data: CatalogData }
  | { view: 'product'; data: ProductData };

type Message = { type: 'opta:appearance'; appearance: ResolvedAppearance };

const safeUrl = (u: string | null) => (u && /^https?:\/\//.test(u) ? u : null);

/**
 * Renderiza a loja com a aparência recebida do Dashboard. Só aceita mensagens
 * da origem do Dashboard e não navega (os links ficam inertes na prévia).
 */
export function PreviewFrame({ initial, origin }: { initial: PreviewData; origin: string }) {
  const [appearance, setAppearance] = useState(initial.data.appearance);

  useEffect(() => {
    function onMessage(e: MessageEvent<Message>) {
      if (e.origin !== origin || e.data?.type !== 'opta:appearance') return;
      const a = e.data.appearance;
      setAppearance({ ...a, logoUrl: safeUrl(a.logoUrl), bannerUrl: safeUrl(a.bannerUrl) });
    }
    window.addEventListener('message', onMessage);
    window.parent?.postMessage({ type: 'opta:ready' }, origin);
    return () => window.removeEventListener('message', onMessage);
  }, [origin]);

  let page;
  if (initial.view === 'catalog') {
    const data = { ...initial.data, appearance };
    page = (
      <StoreFrame shell={data} nav={{ current: 'all' }} intro={false}>
        <CatalogView data={data} />
      </StoreFrame>
    );
  } else if (initial.view === 'product') {
    const data = { ...initial.data, appearance };
    page = (
      <StoreFrame shell={data} nav={{ current: data.product.categories[0]?.slug }} intro={false}>
        <ProductView data={data} />
      </StoreFrame>
    );
  } else if (initial.view === 'intro') {
    // A intro repete por cima do início, para ver a entrada e a saída revelando a loja.
    page = (
      <>
        <StoreHome data={{ ...initial.data, appearance }} intro={false} />
        <div className={`theme-${appearance.template}`} style={themeVars(appearance.colors)}>
          <IntroLoop name={initial.data.store.name} appearance={appearance} />
        </div>
      </>
    );
  } else {
    page = <StoreHome data={{ ...initial.data, appearance }} intro={false} />;
  }

  return (
    <div
      onClickCapture={(e) => {
        const el = e.target as HTMLElement;
        const a = el.closest('a');
        if (a && !a.getAttribute('href')?.startsWith('#')) e.preventDefault();
        // Botões de sacola não mexem na sacola de verdade durante a prévia.
        if (el.closest('.sp-add, .mk-add')) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onSubmitCapture={(e) => e.preventDefault()}
    >
      {page}
    </div>
  );
}
