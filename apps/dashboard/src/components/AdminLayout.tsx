import { useState } from 'react'
import { Outlet, useLocation } from 'react-router'
import { Sidebar } from './Sidebar.tsx'
import { Toaster } from './Toaster.tsx'
import { Topbar } from './Topbar.tsx'

/** Casca da administração da plataforma: o mesmo visual do painel da loja, com o menu da Opta. */
export function AdminLayout() {
  const { pathname } = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="shell" data-menu={menuOpen ? 'open' : undefined}>
      <Sidebar onNavigate={() => setMenuOpen(false)} />
      <button
        type="button"
        className="scrim"
        aria-label="Fechar menu"
        tabIndex={menuOpen ? 0 : -1}
        onClick={() => setMenuOpen(false)}
      />
      <div className="main">
        <Topbar platform onMenu={() => setMenuOpen(true)} />
        <main className="page" key={pathname}>
          <Outlet />
        </main>
      </div>
      <Toaster />
    </div>
  )
}
