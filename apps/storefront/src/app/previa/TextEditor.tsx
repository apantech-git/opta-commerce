'use client';

import { type AppearanceTexts, TEXT_FIELDS } from '@opta/shared';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type TextKey = keyof AppearanceTexts;

export const isTextKey = (v: unknown): v is TextKey => typeof v === 'string' && Object.hasOwn(TEXT_FIELDS, v);

/** Largura do editor na tela (já descontada a redução da prévia). */
const WIDTH = 360;

type Props = {
  field: TextKey;
  /** O texto clicado na página: o editor abre logo abaixo dele. */
  node: HTMLElement;
  initial: string;
  /** Quanto o painel reduz a prévia (0,6 no computador): o editor compensa para ficar legível. */
  scale: number;
  onChange: (value: string) => void;
  onDone: () => void;
  onCancel: () => void;
};

/**
 * Caixa para reescrever um texto da loja direto na prévia. Cada letra vai para
 * o painel na hora (a prévia e o editor do painel acompanham). Enter conclui,
 * Esc volta ao texto de antes.
 */
export function TextEditor({ field, node, initial, scale, onChange, onDone, onCancel }: Props) {
  const info = TEXT_FIELDS[field];
  const [value, setValue] = useState(initial);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const empty = !value.trim();
  const blocked = info.required && empty;

  // Na abertura, rola só o necessário para o texto e a caixa ficarem à vista.
  const placed = useRef(false);

  // Marca o texto em edição e posiciona a caixa logo abaixo dele (ou acima, se não couber).
  useLayoutEffect(() => {
    const el = box.current;
    const target = node.isConnected ? node : document.querySelector<HTMLElement>(`[data-edit="${field}"]`);
    if (!el || !target) return;
    target.setAttribute('data-editing', '');
    const r = target.getBoundingClientRect();
    const w = WIDTH / scale;
    const h = el.offsetHeight / scale;
    const left = Math.min(Math.max(r.left + scrollX, scrollX + 12), scrollX + innerWidth - w - 12);
    const below = r.bottom + scrollY + 12;
    const top = r.bottom + h + 24 > innerHeight && r.top - h - 12 > 0 ? r.top + scrollY - h - 12 : below;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    if (!placed.current) {
      placed.current = true;
      const first = Math.min(top, r.top + scrollY) - 16;
      const last = Math.max(top + h, r.bottom + scrollY) + 16;
      if (first < scrollY) scrollTo({ top: first });
      else if (last > scrollY + innerHeight) scrollTo({ top: Math.min(first, last - innerHeight) });
      // Abre com o texto selecionado, pronto para digitar por cima (sem o navegador rolar de novo).
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    }
    return () => target.removeAttribute('data-editing');
  });

  const change = (v: string) => {
    const next = v.replace(/\s*\n\s*/g, ' ').slice(0, info.max);
    setValue(next);
    onChange(next);
  };

  const finish = () => (blocked ? onCancel() : onDone());

  // Clicou fora da prévia (no painel): conclui, e texto obrigatório vazio volta ao de antes.
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });
  useEffect(() => {
    const onBlur = () => finishRef.current();
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, []);

  const field_ = {
    ref: input,
    value,
    maxLength: info.max,
    'aria-label': info.label,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!blocked) onDone();
      }
    },
  };

  return (
    <div ref={box} className="pe-pop" role="dialog" aria-label={`Editar: ${info.label}`} style={{ width: WIDTH, transform: `scale(${1 / scale})` }}>
      <div className="pe-head">
        <strong>{info.label}</strong>
        <span>
          {value.length}/{info.max}
        </span>
      </div>
      {info.multiline ? <textarea rows={field === 'about' ? 5 : 3} {...field_} /> : <input {...field_} />}
      {blocked ? (
        <p className="pe-note pe-error">Este texto não pode ficar vazio.</p>
      ) : empty ? (
        <p className="pe-note">Vazio, este texto some da loja.</p>
      ) : (
        <p className="pe-note">Enter conclui, Esc desfaz.</p>
      )}
      <div className="pe-actions">
        <button type="button" className="pe-ghost" onClick={onCancel}>
          Desfazer
        </button>
        <button type="button" className="pe-primary" onClick={finish} disabled={blocked}>
          Pronto
        </button>
      </div>
    </div>
  );
}
