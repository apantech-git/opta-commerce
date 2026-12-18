import { useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router'
import { useTheme } from '../lib/theme.ts'
import { Icon } from './Icon.tsx'
import { Notifications } from './Notifications.tsx'

/** Topo das telas. Na administração da plataforma (`platform`), a busca procura lojas e somem as ações da loja. */
export function Topbar({ onMenu, platform = false }: { onMenu: () => void; platform?: boolean }) {
  const { theme, toggle } = useTheme()
  const searchRef = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()

  // Atalho "/" foca a busca, como em boa parte dos painéis.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (e.key !== '/' || target.closest('input, textarea, [contenteditable]')) return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <header className="topbar">
      <button type="button" className="icon-btn menu-btn" aria-label="Abrir menu" onClick={onMenu}>
        <Icon name="menu" />
      </button>

      {platform ? (
        <form
          className="search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            const q = searchRef.current?.value.trim() ?? ''
            navigate(q ? `/admin/lojas?busca=${encodeURIComponent(q)}` : '/admin/lojas', { viewTransition: true })
          }}
        >
          <Icon name="search" size={17} strokeWidth={2} />
          <label className="sr-only" htmlFor="busca-lojas">Buscar lojas</label>
          <input id="busca-lojas" ref={searchRef} type="search" placeholder="Buscar loja, dona, e-mail ou CNPJ" />
          <kbd>/</kbd>
        </form>
      ) : (
        <label className="search">
          <Icon name="search" size={17} strokeWidth={2} />
          <span className="sr-only">Buscar</span>
          <input ref={searchRef} type="search" placeholder="Buscar pedidos, produtos ou clientes" />
          <kbd>/</kbd>
        </label>
      )}

      <div className="topbar-actions">
        <button
          type="button"
          className="icon-btn theme-btn"
          aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
          data-tip={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
          onClick={toggle}
        >
          <Icon name="sun" className="sun" />
          <Icon name="moon" className="moon" />
        </button>
        {!platform && (
          <>
            <Notifications />
            <Link viewTransition to="/ajuda" className="icon-btn" aria-label="Ajuda" data-tip="Ajuda">
              <Icon name="help" />
            </Link>
            <Link viewTransition to="/produtos/novo" className="btn btn-primary" aria-label="Novo produto">
              <Icon name="plus" size={16} strokeWidth={2.2} className="i-plus" />
              <span className="hide-sm">Novo produto</span>
            </Link>
          </>
        )}
      </div>
    </header>
  )
}
