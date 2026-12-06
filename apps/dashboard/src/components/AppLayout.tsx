import { useState } from 'react'
import { Outlet, useLocation } from 'react-router'
import { Sidebar } from './Sidebar.tsx'
import { Toaster } from './Toaster.tsx'
import { Topbar } from './Topbar.tsx'

export function AppLayout() {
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
        <Topbar onMenu={() => setMenuOpen(true)} />
        {/* A chave pela rota remonta a página, e os blocos entram de novo, escalonados. */}
        <main className="page" key={pathname}>
          <Outlet />
        </main>
      </div>
      <Toaster />
    </div>
  )
}
