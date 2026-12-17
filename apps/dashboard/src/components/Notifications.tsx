import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useSession } from '../lib/auth.ts'
import { markSeen, type NoticeKind, seenOf, useNotifications } from '../lib/notifications.ts'
import { Icon, type IconName } from './Icon.tsx'

const KIND_ICON: Record<NoticeKind, IconName> = { setup: 'store', action: 'alert', info: 'history' }

/** Ícone pelo assunto do aviso (o id começa pelo assunto); sem assunto conhecido, pelo tipo. */
function iconFor(id: string, kind: NoticeKind): IconName {
  if (id.startsWith('orders')) return 'truck'
  if (id.startsWith('stock')) return 'box'
  if (id.startsWith('setup-payments') || id.startsWith('payments')) return 'card'
  if (id.startsWith('setup-products')) return 'tag'
  if (id.startsWith('setup-address')) return 'pin'
  if (id.startsWith('setup-appearance')) return 'layers'
  return KIND_ICON[kind]
}

/**
 * Sino do topo: abre os avisos da loja. A bolinha aparece quando há algo que
 * a pessoa ainda não viu neste navegador; abrir o sino marca tudo como visto.
 */
export function Notifications() {
  const session = useSession()
  const storeId = session?.store.id ?? ''
  const { pathname } = useLocation()
  const { notices, unseen } = useNotifications(storeId, pathname)
  const [open, setOpen] = useState(false)
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  // Fecha ao trocar de página.
  const [lastPath, setLastPath] = useState(pathname)
  if (lastPath !== pathname) {
    setLastPath(pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  function toggle() {
    if (open) return setOpen(false)
    // Guarda o que era novo antes de marcar como visto, para destacar na lista.
    const seenBefore = new Set(seenOf(storeId))
    setFresh(new Set((notices?.items ?? []).filter((n) => !seenBefore.has(n.id)).map((n) => n.id)))
    setOpen(true)
    markSeen(storeId)
  }

  const items = notices?.items ?? []
  const setup = notices?.setup
  const label = unseen ? `Avisos (${unseen} ${unseen === 1 ? 'novo' : 'novos'})` : 'Avisos'

  return (
    <div className="notif" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="icon-btn bell"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        data-tip={open ? undefined : 'Avisos'}
        onClick={toggle}
      >
        <Icon name="bell" />
        {unseen > 0 && <span className="dot" aria-hidden="true" />}
      </button>

      {open && (
        <div className="notif-panel" id={panelId} role="dialog" aria-label="Avisos">
          <div className="notif-head">
            <h2>Avisos</h2>
            {items.length > 0 && <span className="muted">{items.length === 1 ? '1 aviso' : `${items.length} avisos`}</span>}
          </div>

          {setup && setup.done < setup.total && (
            <div className="notif-setup">
              <div className="notif-setup-top">
                <strong>Configuração da loja</strong>
                <span className="num">
                  {setup.done} de {setup.total}
                </span>
              </div>
              <div className="notif-steps" role="img" aria-label={`${setup.done} de ${setup.total} passos feitos`}>
                {Array.from({ length: setup.total }, (_, i) => (
                  <i key={i} data-done={i < setup.done || undefined} />
                ))}
              </div>
              <p>
                {setup.total - setup.done === 1 ? 'Falta 1 passo' : `Faltam ${setup.total - setup.done} passos`} para a loja ficar pronta.
              </p>
            </div>
          )}

          {!notices ? (
            <div className="notif-empty">
              <span className="spinner" aria-label="Carregando" />
            </div>
          ) : items.length === 0 ? (
            <div className="notif-empty">
              <span className="notif-empty-icon">
                <Icon name="check" size={20} strokeWidth={2.4} />
              </span>
              <strong>Tudo em dia</strong>
              <span className="muted">Quando algo precisar de você, aparece aqui.</span>
            </div>
          ) : (
            <ul className="notif-list">
              {items.map((n) => (
                <li key={n.id} className="notif-item" data-kind={n.kind} data-new={fresh.has(n.id) || undefined}>
                  <span className="notif-icon" aria-hidden="true">
                    <Icon name={iconFor(n.id, n.kind)} size={17} />
                  </span>
                  <div className="notif-body">
                    <strong>
                      {n.title}
                      {fresh.has(n.id) && <span className="sr-only"> (novo)</span>}
                    </strong>
                    <p>{n.body}</p>
                    <Link viewTransition to={n.href} className="notif-cta" onClick={() => setOpen(false)}>
                      {n.cta}
                      <Icon name="arrow" size={13} strokeWidth={2.2} />
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
