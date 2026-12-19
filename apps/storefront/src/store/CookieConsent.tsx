'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { configureTracking, onConsentChange, pageView, readConsent, setConsent, type Tracking } from '@/lib/tracking';
import { withStore } from './AuthView';

/**
 * Aviso de cookies da loja: só aparece se o lojista configurou o Google
 * Analytics ou o Pixel da Meta, e nada é medido antes de o cliente aceitar.
 */
export function CookieConsent({ slug, tracking }: { slug: string; tracking: Tracking | null }) {
  const pathname = usePathname();
  const first = useRef(true);
  const consent = useSyncExternalStore(
    onConsentChange,
    () => readConsent(slug),
    () => 'denied' as const,
  );

  useEffect(() => {
    configureTracking(slug, tracking);
  }, [slug, tracking]);

  // Navegação dentro da loja: página nova para o Pixel.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    pageView();
  }, [pathname]);

  // No servidor (e na hidratação) a escolha é desconhecida: o aviso só aparece no navegador.
  if (!tracking || consent) return null;
  const who = [tracking.ga4Id && 'do Google Analytics', tracking.metaPixelId && 'da Meta (Facebook e Instagram)'].filter(Boolean).join(' e ');
  return (
    <div className="sp-cookies" role="region" aria-label="Aviso de cookies">
      <p>
        Usamos cookies {who} para entender como a loja é usada e medir os anúncios. Eles só são ativados se você aceitar.{' '}
        <Link href={withStore('/privacidade', slug)}>Política de privacidade</Link>
      </p>
      <div className="sp-cookies-actions">
        <button type="button" className="sp-cookies-no" onClick={() => setConsent(slug, 'denied')}>
          Recusar
        </button>
        <button type="button" className="sp-btn" onClick={() => setConsent(slug, 'granted')}>
          Aceitar
        </button>
      </div>
    </div>
  );
}

/** Na política de privacidade: volta a perguntar sobre os cookies. */
export function CookieSettings({ slug }: { slug: string }) {
  const consent = useSyncExternalStore(
    onConsentChange,
    () => readConsent(slug),
    () => null,
  );
  return (
    <p>
      Sua escolha atual: <strong>{consent === 'granted' ? 'aceitos' : consent === 'denied' ? 'recusados' : 'ainda não escolhida'}</strong>.{' '}
      <button type="button" className="sp-link-btn" onClick={() => setConsent(slug, null)}>
        Mudar minha escolha
      </button>
    </p>
  );
}
