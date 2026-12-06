import { useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { initials, logout, roleShort, storeUrl, useSession } from '../lib/auth.ts'
import { nav } from '../nav.ts'
import { Icon } from './Icon.tsx'

type Pill = { y: number; h: number }

export function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const navRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const session = useSession()
  const host = session ? new URL(storeUrl(session.store.slug)).host : ''

  async function onLogout() {
    await logout().catch(() => {})
    navigate('/entrar', { replace: true })
  }
  const [pill, setPill] = useState<Pill | null>(null)
  const [animate, setAnimate] = useState(false)

  // A pílula escura desliza até o item ativo a cada troca de página.
  useLayoutEffect(() => {
    const active = navRef.current?.querySelector<HTMLElement>('a[aria-current="page"]')
    setPill(active ? { y: active.offsetTop, h: active.offsetHeight } : null)
  }, [pathname])

  useLayoutEffect(() => {
    if (!pill || animate) return
    const id = requestAnimationFrame(() => setAnimate(true))
    return () => cancelAnimationFrame(id)
  }, [pill, animate])

  return (
    <aside className="sidebar" aria-label="Navegação">
      <Link to="/" className="brand" onClick={onNavigate}>
        <span className="brand-mark">
          <Icon name="logo" size={18} strokeWidth={2.4} />
        </span>
        <span className="brand-name">
          <strong>Opta</strong>
          <span>Commerce</span>
        </span>
      </Link>

      <span className="nav-label">Loja</span>
      <nav className="nav" ref={navRef} aria-label="Menu principal">
        {pill && (
          <span
            className="nav-pill"
            data-animate={animate || undefined}
            style={{ transform: `translateY(${pill.y}px)`, height: pill.h }}
          />
        )}
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className="nav-link"
            onClick={onNavigate}
          >
            <Icon name={item.icon} />
            <span className="label">{item.label}</span>
            {item.badge && (
              <span className="nav-badge" aria-label={`${item.badge} pendentes`}>
                {item.badge}
              </span>
            )}
            {item.tag && <span className="nav-tag">{item.tag}</span>}
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-foot">
        <div className="store-card">
          <span className="status">
            <span className="live-dot" aria-hidden="true" />
            Sua loja está no ar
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
        <div className="user-chip">
          <span className="avatar">{initials(session?.user.name ?? '')}</span>
          <Link to="/conta" className="user-chip-link" onClick={onNavigate} title="Minha conta">
            <strong>{session?.user.name}</strong>
            <span>
              {session?.store.name} · {session ? roleShort[session.role] : ''}
            </span>
          </Link>
          <button type="button" className="logout-btn" aria-label="Sair" title="Sair" onClick={onLogout}>
            <Icon name="logout" size={17} />
          </button>
        </div>
      </div>
    </aside>
  )
}
