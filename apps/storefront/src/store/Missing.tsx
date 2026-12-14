import Link from 'next/link';
import { redirectIfMoved, type StoreShell } from '@/lib/storefront';
import { StoreFrame } from '@/themes/StoreHome';

/**
 * Endereço de loja que não existe (ou está suspensa). Se for o endereço antigo
 * de uma loja que trocou de nome, leva para a mesma página no endereço novo.
 */
export async function StoreMissing({ slug, path = '/', host = null }: { slug?: string | null; path?: string; host?: string | null }) {
  if (slug) await redirectIfMoved(slug, path, host);
  return (
    <main className="shell">
      <div>
        <h1>Loja não encontrada</h1>
        <p>Confira o endereço digitado.</p>
      </div>
    </main>
  );
}

/** Página que não existe dentro de uma loja que existe: mantém o visual dela e oferece um caminho. */
export function PageMissing({ shell, title, text }: { shell: StoreShell; title: string; text: string }) {
  return (
    <StoreFrame shell={shell}>
      <title>{`${title} | ${shell.store.name}`}</title>
      <div className="sp-empty">
        <h1>{title}</h1>
        <p>{text}</p>
        <Link href="/produtos" className="sp-btn">
          Ver todos os produtos
        </Link>
      </div>
    </StoreFrame>
  );
}
