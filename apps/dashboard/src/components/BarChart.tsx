import { stagger } from '../lib/motion.ts'

export type BarPoint = { key: string; value: number; tip: string; sub: string }

/** Topo do eixo em quatro faixas "redondas": cada faixa vale 1, 2, 2,5 ou 5 vezes uma potência de 10. */
function niceMax(v: number) {
  if (v <= 0) return 4
  const step = v / 4
  const p = 10 ** Math.floor(Math.log10(step))
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= step) ?? 10) * p * 4
}

/**
 * Barras de uma série só, no visual do gráfico da tela inicial: eixo com
 * quatro faixas, rótulos de data embaixo e o valor ao passar o mouse.
 */
export function BarChart({
  points,
  xLabels,
  yFormat,
  label,
}: {
  points: BarPoint[]
  xLabels: string[]
  yFormat: (v: number) => string
  label: string
}) {
  const max = niceMax(Math.max(0, ...points.map((p) => p.value)))
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => yFormat(max * f))
  return (
    <div className="chart">
      <div className="chart-y num" aria-hidden="true">
        {ticks.map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
      <div className="chart-plot">
        <div className="bars bars-single" role="img" aria-label={label}>
          {points.map((p, i) => (
            <div
              key={p.key}
              className="bar"
              // Nas pontas, a dica abre para dentro do gráfico (e não passa da tela).
              data-edge={i < points.length / 3 ? 'start' : i >= (points.length * 2) / 3 ? 'end' : undefined}
              style={stagger(i, { '--h': `${p.value > 0 ? Math.max(1.5, (p.value / max) * 100).toFixed(1) : 0}%`, '--a': 0, '--b': 1 })}
            >
              <span className="seg-b" />
              <span className="bar-tip num">
                {p.tip}
                <small>{p.sub}</small>
              </span>
            </div>
          ))}
        </div>
        <div className="chart-x num" aria-hidden="true">
          {xLabels.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
      </div>
    </div>
  )
}
