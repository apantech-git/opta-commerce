'use client';

import { inkOn, introSeconds, type ResolvedAppearance } from '@opta/shared';
import { type CSSProperties, useEffect, useState } from 'react';

/** Marca na sessão do navegador: a intro aparece uma vez por visita. */
export const INTRO_KEY = 'opta-intro';
/** Quanto dura a saída (fade ou cortina), em segundos. */
const EXIT = 0.7;

type Props = {
  name: string;
  appearance: ResolvedAppearance;
  /** Na prévia do painel, a intro repete sem parar e ignora a sessão. */
  preview?: boolean;
};

/**
 * Tela de abertura da loja: a logo (ou o nome) e uma frase, com o efeito de
 * entrada escolhido. Sem frase, mostra "Carregando a loja". Um clique ou uma
 * tecla pula. Quem já viu nesta visita não vê de novo: o script do layout marca
 * o <html> antes da página aparecer, e o CSS esconde a intro.
 */
export function Intro({ name, appearance, preview }: Props) {
  const { intro, colors, logoUrl } = appearance;
  const [skipped, setSkipped] = useState(false);
  const seconds = introSeconds(intro.seconds);

  useEffect(() => {
    if (preview || !intro.enabled) return;
    try {
      sessionStorage.setItem(INTRO_KEY, '1');
    } catch {
      // Navegação privada sem sessionStorage: a intro só aparece de novo ao recarregar.
    }
    const done = () => {
      document.documentElement.dataset.intro = 'seen';
    };
    const timer = window.setTimeout(done, (seconds + EXIT) * 1000);
    const skip = () => {
      setSkipped(true);
      window.setTimeout(done, 300);
    };
    window.addEventListener('keydown', skip, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', skip);
    };
  }, [preview, seconds, intro.enabled]);

  if (!preview && !intro.enabled) return null;

  const bg = intro.background === 'primary' ? colors.primary : colors.background;
  const ink = intro.background === 'primary' ? inkOn(colors.primary) : colors.text;
  const style = { '--intro-bg': bg, '--intro-ink': ink, '--intro-s': `${seconds}s`, '--intro-exit': `${EXIT}s` } as CSSProperties;
  const text = intro.text.trim();

  return (
    <div
      className={`intro${preview ? ' intro-preview' : ''}`}
      data-anim={intro.animation}
      data-skip={skipped || undefined}
      style={style}
      aria-hidden="true"
      onClick={() => {
        if (preview) return;
        setSkipped(true);
        window.setTimeout(() => {
          document.documentElement.dataset.intro = 'seen';
        }, 300);
      }}
    >
      <div className="intro-in">
        <div className="intro-logo" data-invert={(logoUrl && intro.background === 'primary' && ink === '#ffffff') || undefined}>
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" />
          ) : (
            <span>{name}</span>
          )}
        </div>
        <i className="intro-line" />
        {text ? (
          <p className="intro-text">{text}</p>
        ) : (
          <p className="intro-text intro-loading">
            Carregando a loja
            <span className="intro-dots">
              <b>.</b>
              <b>.</b>
              <b>.</b>
            </span>
          </p>
        )}
      </div>
      <span className="intro-bar" />
    </div>
  );
}

/** Na prévia: repete a intro com uma pausa entre uma e outra (desligada, não roda). */
export function IntroLoop({ name, appearance }: { name: string; appearance: ResolvedAppearance }) {
  const [run, setRun] = useState(0);
  const seconds = introSeconds(appearance.intro.seconds);
  const signature = JSON.stringify([appearance.intro, appearance.logoUrl, appearance.colors]);

  // Qualquer ajuste recomeça a intro do início; depois ela repete sozinha.
  const [last, setLast] = useState(signature);
  if (last !== signature) {
    setLast(signature);
    setRun((r) => r + 1);
  }

  useEffect(() => {
    if (!appearance.intro.enabled) return;
    const timer = window.setTimeout(() => setRun((r) => r + 1), (seconds + EXIT + 1.4) * 1000);
    return () => window.clearTimeout(timer);
  }, [run, seconds, appearance.intro.enabled]);

  // Desligada: a prévia para de animar e mostra só a loja, com um aviso.
  if (!appearance.intro.enabled) return <p className="intro-off">Intro desligada: os clientes entram direto na loja.</p>;
  return <Intro key={run} name={name} appearance={appearance} preview />;
}
