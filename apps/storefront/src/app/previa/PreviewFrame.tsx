'use client';

import { type ResolvedAppearance, TEXT_FIELDS } from '@opta/shared';
import { type CSSProperties, useEffect, useState } from 'react';
import type { CatalogData, ProductData, StorefrontData } from '@/lib/storefront';
import { CatalogView } from '@/store/CatalogView';
import { ProductView } from '@/store/ProductView';
import { IntroLoop } from '@/themes/Intro';
import { themeVars } from '@/themes/parts';
import { StoreFrame, StoreHome } from '@/themes/StoreHome';
import { isTextKey, TextEditor, type TextKey } from './TextEditor';

export type PreviewData =
  | { view: 'home'; data: StorefrontData }
  | { view: 'intro'; data: StorefrontData }
  | { view: 'catalog'; data: CatalogData }
  | { view: 'product'; data: ProductData };

/** O painel manda a aparência, quanto reduz a prévia e se o lojista pode editar os textos. */
type Message = { type: 'opta:appearance'; appearance: ResolvedAppearance; scale?: number; editable?: boolean };

type Editing = { field: TextKey; node: HTMLElement; original: string };

const safeUrl = (u: string | null) => (u && /^https?:\/\//.test(u) ? u : null);

/**
 * Renderiza a loja com a aparência recebida do Dashboard. Só aceita mensagens
 * da origem do Dashboard e não navega (os links ficam inertes na prévia).
 * Os textos marcados com data-edit abrem um editor ao clicar; o que é digitado
 * volta para o painel (opta:edit), que valida e guarda no rascunho.
 */
export function PreviewFrame({ initial, origin }: { initial: PreviewData; origin: string }) {
  const [appearance, setAppearance] = useState(initial.data.appearance);
  const [scale, setScale] = useState(1);
  const [editable, setEditable] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  // Na intro, a página fica por baixo da animação: não dá para clicar nos textos.
  const canEdit = editable && initial.view !== 'intro';

  useEffect(() => {
    function onMessage(e: MessageEvent<Message>) {
      if (e.origin !== origin || e.data?.type !== 'opta:appearance') return;
      const a = e.data.appearance;
      setAppearance({ ...a, logoUrl: safeUrl(a.logoUrl), bannerUrl: safeUrl(a.bannerUrl) });
      const s = Number(e.data.scale);
      setScale(Number.isFinite(s) && s >= 0.2 && s <= 1 ? s : 1);
      setEditable(e.data.editable === true);
    }
    window.addEventListener('message', onMessage);
    window.parent?.postMessage({ type: 'opta:ready' }, origin);
    return () => window.removeEventListener('message', onMessage);
  }, [origin]);

  function setText(field: TextKey, value: string) {
    setAppearance((a) => ({ ...a, texts: { ...a.texts, [field]: value } }));
    window.parent?.postMessage({ type: 'opta:edit', field, value }, origin);
  }

  /** Fecha o editor. Texto obrigatório que ficou vazio volta ao que era. */
  function close(revert: boolean) {
    if (!editing) return;
    const current = appearance.texts[editing.field];
    if (revert || (!current.trim() && TEXT_FIELDS[editing.field].required)) setText(editing.field, editing.original);
    setEditing(null);
  }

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
      className={canEdit ? 'pe-on' : undefined}
      style={{ '--pe-s': scale } as CSSProperties}
      onClickCapture={(e) => {
        const el = e.target as HTMLElement;
        if (el.closest('.pe-pop')) return;
        // Clicar num texto marcado abre o editor dele (e conclui o que estava aberto).
        const target = canEdit ? el.closest<HTMLElement>('[data-edit]') : null;
        const field = target?.dataset.edit;
        if (target && isTextKey(field)) {
          e.preventDefault();
          e.stopPropagation();
          if (editing?.node === target) return;
          close(false);
          setEditing({ field, node: target, original: appearance.texts[field] });
          return;
        }
        if (editing) {
          e.preventDefault();
          e.stopPropagation();
          close(false);
          return;
        }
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
      {editing && (
        <TextEditor
          key={editing.field}
          field={editing.field}
          node={editing.node}
          initial={appearance.texts[editing.field]}
          scale={scale}
          onChange={(v) => setText(editing.field, v)}
          onDone={() => close(false)}
          onCancel={() => close(true)}
        />
      )}
    </div>
  );
}
