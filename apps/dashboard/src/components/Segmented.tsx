import { stagger } from '../lib/motion.ts'

type Option<T extends string> = { value: T; label: string }

/**
 * Seletor de opções com o indicador escuro deslizando até a escolhida
 * (abas, filtros, situação). Valor fora da lista esconde o indicador.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  role = 'group',
  scroll = false,
}: {
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
  label: string
  role?: 'group' | 'tablist'
  /** Muitas opções: em tela estreita, rola de lado em vez de espremer. */
  scroll?: boolean
}) {
  const k = options.findIndex((o) => o.value === value)
  const control = (
    <div
      className="segmented"
      role={role}
      aria-label={label}
      data-empty={k < 0 || undefined}
      style={stagger(0, { '--n': options.length, '--k': Math.max(0, k) })}
    >
      <span className="segmented-thumb" aria-hidden="true" />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role={role === 'tablist' ? 'tab' : undefined}
          aria-selected={role === 'tablist' ? o.value === value : undefined}
          aria-pressed={role === 'group' ? o.value === value : undefined}
          onClick={() => o.value !== value && onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
  return scroll ? <div className="segmented-scroll">{control}</div> : control
}
