import { useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { initials, isPlatform, logout, roleShort, storeUrl, useAnySession } from '../lib/auth.ts'
import { useChatUnread } from '../lib/chat.ts'
import { stagger } from '../lib/motion.ts'
import { useOrderSummary } from '../lib/orders.ts'
import { adminNav, nav } from '../nav.ts'
import { Icon } from './Icon.tsx'

/** Bordas da pílula medidas a partir do topo e da base do menu; `dir` diz para onde ela foi. */
type Pill = { top: number; bottom: number; dir: 'up' | 'down' }

/** Pedidos pagos esperando separação ou envio; recarrega a cada troca de página. Só na loja. */
function ToShipBadge() {
  const { pathname } = useLocation()
  const orders = useOrderSummary(pathname)
  if (!orders?.toShip) return null
  return (
    <span className="nav-badge" aria-label={`${orders.toShip} para enviar`}>
      {orders.toShip}
    </span>
  )
}

/** Conversas com mensagem não vista (loja: clientes e Opta; Opta: lojas). */
function ChatBadge({ admin }: { admin: boolean }) {
  const { pathname } = useLocation()
  const unread = useChatUnread(admin, pathname)
  if (!unread?.total) return null
  return (
    <span className="nav-badge" aria-label={`${unread.total} ${unread.total === 1 ? 'conversa' : 'conversas'} com mensagem nova`}>
      {unread.total}
    </span>
  )
}

/** Menu lateral: o da loja ou, para a equipe da Opta, o da administração da plataforma. */
export function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const navRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const any = useAnySession()
  const platform = isPlatform(any)
  const session = platform ? null : any
  const host = session ? new URL(storeUrl(session.store.slug)).host : ''
  const items = platform ? adminNav : nav.filter((item) => !item.owner || session?.role === 'owner')
  const home = platform ? '/admin' : '/'

  async function onLogout() {
    await logout().catch(() => {})
    navigate('/entrar', { replace: true })
  }
  const [pill, setPill] = useState<Pill | null>(null)
  const [animate, setAnimate] = useState(false)

  // A pílula escura vai até o item ativo a cada troca de página. As duas bordas
  // andam separadas: a da frente sai antes e a de trás alcança depois, então a
  // pílula se estica no caminho e encolhe ao chegar.
  useLayoutEffect(() => {
    const navEl = navRef.current
    const active = navEl?.querySelector<HTMLElement>('a[aria-current="page"]')
    if (!navEl || !active) return setPill(null)
    const top = active.offsetTop
    const bottom = navEl.clientHeight - (active.offsetTop + active.offsetHeight)
    setPill((prev) => ({ top, bottom, dir: prev && top < prev.top ? 'up' : 'down' }))
  }, [pathname])

  useLayoutEffect(() => {
    if (!pill || animate) return
    const id = requestAnimationFrame(() => setAnimate(true))
    return () => cancelAnimationFrame(id)
  }, [pill, animate])

  return (
    <aside className="sidebar" aria-label="Navegação">
      <Link viewTransition to={home} className="brand" onClick={onNavigate}>
        <span className="brand-mark">
          <Icon name="logo" size={18} strokeWidth={2.4} />
        </span>
        <span className="brand-name">
          <strong>Opta</strong>
          <span>Commerce</span>
        </span>
      </Link>

      <span className="nav-label">{platform ? 'Opta' : 'Loja'}</span>
      <nav className="nav" ref={navRef} aria-label="Menu principal">
        {pill && (
          <span
            className="nav-pill"
            data-animate={animate || undefined}
            data-dir={pill.dir}
            style={{ top: pill.top, bottom: pill.bottom }}
          />
        )}
        {items.map((item, i) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === home}
            className="nav-link reveal"
            style={stagger(i + 1)}
            viewTransition
            onClick={onNavigate}
          >
            <Icon name={item.icon} />
            <span className="label">{item.label}</span>
            {item.to === '/pedidos' && <ToShipBadge />}
            {(item.to === '/mensagens' || item.to === '/admin/mensagens') && <ChatBadge admin={platform} />}
            {item.tag && <span className="nav-tag">{item.tag}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-foot">
        {session && (
        <div className="store-card" data-suspended={session.store.status === 'suspended' || undefined}>
          <span className="status">
            <span className="live-dot" aria-hidden="true" />
            {session.store.status === 'suspended' ? 'Loja suspensa pela Opta' : 'Sua loja está no ar'}
          </span>
          <strong>{host}</strong>
          <a
            className="link"
            href={session ? storeUrl(session.store.slug) : undefined}
            target="_blank"
            rel="noreferrer"
            style={{ alignSelf: 'flex-start' }}
          >
            Abrir loja <Icon name="arrow" size={14} strokeWidth={2} />
          </a>
        </div>
        )}
        <div className="user-chip">
          <span className="avatar">{initials(any?.user.name ?? '')}</span>
          <Link viewTransition to={platform ? '/admin/conta' : '/conta'} className="user-chip-link" onClick={onNavigate} title="Minha conta">
            <strong>{any?.user.name}</strong>
            <span>{session ? `${session.store.name} · ${roleShort[session.role]}` : 'Opta · Admin'}</span>
          </Link>
          <button type="button" className="logout-btn" aria-label="Sair" title="Sair" onClick={onLogout}>
            <Icon name="logout" size={17} />
          </button>
        </div>
      </div>
    </aside>
  )
}
