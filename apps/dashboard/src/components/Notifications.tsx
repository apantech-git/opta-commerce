import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useSession } from '../lib/auth.ts'
import { markRead, markUnread, type NoticeKind, useNotifications } from '../lib/notifications.ts'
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
 * Sino do topo: abre os avisos da loja. O número mostra quantos a pessoa
 * ainda não leu neste navegador. Cada aviso tem "Marcar como lido"; abrir
 * o aviso também marca.
 */
export function Notifications() {
  const session = useSession()
  const storeId = session?.store.id ?? ''
  const { pathname } = useLocation()
  const { notices, read, unread } = useNotifications(storeId, pathname)
  const [open, setOpen] = useState(false)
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
    setOpen((v) => !v)
  }

  const items = notices?.items ?? []
  const setup = notices?.setup
  const label = unread ? `Avisos (${unread} não ${unread === 1 ? 'lido' : 'lidos'})` : 'Avisos'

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
        {unread > 0 && (
          <span className="bell-count" aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="notif-panel" id={panelId} role="dialog" aria-label="Avisos">
          <div className="notif-head">
            <h2>Avisos</h2>
            {items.length > 0 && (
              <span className="muted">{unread ? `${unread} não ${unread === 1 ? 'lido' : 'lidos'}` : 'Todos lidos'}</span>
            )}
            {unread > 0 && (
              <button type="button" className="notif-read-all" onClick={() => markRead(storeId)}>
                Marcar todos como lidos
              </button>
            )}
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
              {items.map((n) => {
                const isRead = read.has(n.id)
                return (
                <li key={n.id} className="notif-item" data-kind={n.kind} data-read={isRead || undefined}>
                  <span className="notif-icon" aria-hidden="true">
                    <Icon name={iconFor(n.id, n.kind)} size={17} />
                  </span>
                  <div className="notif-body">
                    <strong>
                      {n.title}
                      {!isRead && <span className="sr-only"> (não lido)</span>}
                    </strong>
                    <p>{n.body}</p>
                    <div className="notif-actions">
                      <Link
                        viewTransition
                        to={n.href}
                        className="notif-cta"
                        onClick={() => {
                          markRead(storeId, [n.id])
                          setOpen(false)
                        }}
                      >
                        {n.cta}
                        <Icon name="arrow" size={13} strokeWidth={2.2} />
                      </Link>
                      <button
                        type="button"
                        className="notif-mark"
                        onClick={() => (isRead ? markUnread(storeId, n.id) : markRead(storeId, [n.id]))}
                      >
                        {isRead ? 'Marcar como não lido' : 'Marcar como lido'}
                      </button>
                    </div>
                  </div>
                </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
