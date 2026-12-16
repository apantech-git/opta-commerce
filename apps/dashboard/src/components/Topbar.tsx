import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { useTheme } from '../lib/theme.ts'
import { Icon } from './Icon.tsx'

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const { theme, toggle } = useTheme()
  const searchRef = useRef<HTMLInputElement>(null)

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

      <label className="search">
        <Icon name="search" size={17} strokeWidth={2} />
        <span className="sr-only">Buscar</span>
        <input ref={searchRef} type="search" placeholder="Buscar pedidos, produtos ou clientes" />
        <kbd>/</kbd>
      </label>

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
        <button type="button" className="icon-btn bell" aria-label="Notificações (há novas)" data-tip="Notificações">
          <Icon name="bell" />
          <span className="dot" aria-hidden="true" />
        </button>
        <Link viewTransition to="/ajuda" className="icon-btn" aria-label="Ajuda" data-tip="Ajuda">
          <Icon name="help" />
        </Link>
        <Link viewTransition to="/produtos/novo" className="btn btn-primary" aria-label="Novo produto">
          <Icon name="plus" size={16} strokeWidth={2.2} className="i-plus" />
          <span className="hide-sm">Novo produto</span>
        </Link>
      </div>
    </header>
  )
}
