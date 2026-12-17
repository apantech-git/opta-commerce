import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { dismiss, type ToastTone, useToasts } from '../lib/toast.ts'
import { Icon, type IconName } from './Icon.tsx'

const ICON: Record<ToastTone, IconName> = { success: 'check', error: 'alert', info: 'info' }

/** O popup modal aberto por último, se houver. */
const openModal = () => [...document.querySelectorAll('dialog')].filter((d) => d.matches(':modal')).at(-1) ?? null

/**
 * Os popups do painel são <dialog> modais: ficam acima de qualquer z-index e
 * deixam o resto da página inerte (sem clique e fora do leitor de tela). Com um
 * popup aberto, os toasts aparecem dentro dele; sem popup, no rodapé da página.
 */
export function Toaster() {
  const toasts = useToasts()
  const [host, setHost] = useState<HTMLDialogElement | null>(null)

  useEffect(() => {
    const update = () => setHost(openModal())
    update()
    const watch = new MutationObserver(update)
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] })
    return () => watch.disconnect()
  }, [])

  const list = (
    <div className="toaster" role="status" aria-live="polite">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          className="toast"
          data-tone={t.tone}
          data-leaving={t.leaving || undefined}
          onClick={() => dismiss(t.id)}
        >
          <span className="toast-icon" aria-hidden="true">
            <Icon name={ICON[t.tone]} size={14} strokeWidth={2.8} />
          </span>
          {t.tone === 'error' && <span className="sr-only">Erro: </span>}
          {t.text}
        </button>
      ))}
    </div>
  )
  return host ? createPortal(list, host) : list
}
