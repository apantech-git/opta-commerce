import { Icon, type IconName } from './Icon.tsx'
import { stagger, useCountUp } from '../lib/motion.ts'

/**
 * Indicador do topo das telas (número grande que conta até o valor).
 * Com `onClick`, vira um filtro: `active` marca o que está aplicado.
 */
export function Stat({
  i,
  icon,
  label,
  value,
  format = (v) => new Intl.NumberFormat('pt-BR').format(Math.round(v)),
  note,
  onClick,
  active,
}: {
  i: number
  icon: IconName
  label: string
  value: number | null
  format?: (v: number) => string
  note?: string
  onClick?: () => void
  active?: boolean
}) {
  const shown = useCountUp(value ?? 0, 900, 80 + i * 50)
  const body = (
    <>
      <span className="kpi-icon">
        <Icon name={icon} />
      </span>
      <div className="kpi-body">
        <span className="kpi-label">{label}</span>
        <div className="kpi-value">
          <strong className="num" aria-label={value == null ? 'carregando' : format(value)}>
            {value == null ? '—' : format(shown)}
          </strong>
        </div>
        {note && <span className="kpi-note">{note}</span>}
      </div>
    </>
  )
  return onClick ? (
    <button type="button" className="card kpi stat lift reveal" style={stagger(i)} onClick={onClick} aria-pressed={!!active}>
      {body}
    </button>
  ) : (
    <div className="card kpi stat reveal" style={stagger(i)}>
      {body}
    </div>
  )
}
