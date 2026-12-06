import { formatBRL, platformFee } from '@opta/shared'
import { useState } from 'react'
import { Link } from 'react-router'
import { Icon, type IconName } from '../components/Icon.tsx'
import {
  asaasFeesCents,
  dailySales,
  lowStock,
  type OrderStatus,
  recentOrders,
  shipToday,
  topProducts,
  visits,
} from '../data/sample.ts'
import { firstName, storeUrl, useSession } from '../lib/auth.ts'
import { stagger, useCountUp } from '../lib/motion.ts'

const intFmt = new Intl.NumberFormat('pt-BR')
const dayFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })
const longFmt = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })

const grossCents = dailySales.reduce((sum, d) => sum + d.cents, 0)
const totalOrders = dailySales.reduce((sum, d) => sum + d.orders, 0)

function greeting(hour: number) {
  if (hour < 12) return 'Bom dia'
  if (hour < 18) return 'Boa tarde'
  return 'Boa noite'
}

export function Home() {
  const [now] = useState(() => new Date())
  const today = longFmt.format(now)
  const session = useSession()

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>{greeting(now.getHours())}, {firstName(session?.user.name ?? '')}</h1>
          <p>
            {today.charAt(0).toUpperCase() + today.slice(1)} · {shipToday.total} pedidos esperando
            envio · loja no ar
          </p>
        </div>
        <div className="page-head-actions">
          <a
            className="btn btn-ghost"
            href={session ? storeUrl(session.store.slug) : undefined}
            target="_blank"
            rel="noreferrer"
          >
            Ver minha loja <Icon name="arrow" size={16} strokeWidth={2} className="i-arrow" />
          </a>
          <Link viewTransition className="btn btn-primary" to="/pedidos">
            Separar pedidos
          </Link>
        </div>
      </div>

      <div className="grid grid-kpi">
        <Kpi
          i={1}
          icon="money"
          label="Vendas do mês"
          target={grossCents}
          format={(v) => formatBRL(Math.round(v))}
          delta="↑ 12,4%"
          note="vs. 30 dias anteriores"
        />
        <Kpi
          i={2}
          icon="bag"
          label="Pedidos"
          target={totalOrders}
          format={(v) => intFmt.format(Math.round(v))}
          delta="↑ 8,1%"
          note={`${shipToday.total} esperando envio`}
        />
        <Kpi
          i={3}
          icon="ticket"
          label="Ticket médio"
          target={Math.round(grossCents / totalOrders)}
          format={(v) => formatBRL(Math.round(v))}
          delta="↓ 1,8%"
          down
          note="vs. 30 dias anteriores"
        />
        <Kpi
          i={4}
          icon="eye"
          label="Visitas na loja"
          target={visits.total}
          format={(v) => intFmt.format(Math.round(v))}
          delta="↑ 5,0%"
          note={`conversão de ${visits.conversion}`}
        />
      </div>

      <div className="grid grid-main">
        <SalesChart now={now} />
        <div className="stack">
          <ShipToday />
          <Payout />
        </div>
      </div>

      <div className="grid grid-main">
        <RecentOrders />
        <LowStock />
      </div>

      <div className="grid grid-main">
        <TopProducts />
        <section className="card card-dashed reveal" style={stagger(10)}>
          <div className="card-head" style={{ justifyContent: 'flex-start', alignItems: 'center' }}>
            <Icon name="instagram" size={22} />
            <h2>Instagram e Facebook</h2>
          </div>
          <p style={{ fontSize: 14, color: 'var(--ink-2)' }}>
            Vincule as redes da loja para ver seguidores, alcance e posts recentes aqui no painel.
          </p>
          <Link viewTransition to="/redes-sociais" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
            Vincular redes
          </Link>
          <span className="card-note">Chega na fase 2</span>
        </section>
      </div>
    </>
  )
}

function Kpi(props: {
  i: number
  icon: IconName
  label: string
  target: number
  format: (v: number) => string
  delta: string
  down?: boolean
  note: string
}) {
  const value = useCountUp(props.target, 1200, 150 + props.i * 60)
  return (
    <div className="card kpi lift reveal" style={stagger(props.i)}>
      <span className="kpi-icon">
        <Icon name={props.icon} />
      </span>
      <div className="kpi-body">
        <span className="kpi-label">{props.label}</span>
        <div className="kpi-value">
          <strong className="num" aria-label={props.format(props.target)}>
            {props.format(value)}
          </strong>
          <span className={`chip ${props.down ? 'chip-outline' : 'chip-solid'}`}>{props.delta}</span>
        </div>
        <span className="kpi-note">{props.note}</span>
      </div>
    </div>
  )
}

type Mode = 'revenue' | 'orders'

function SalesChart({ now }: { now: Date }) {
  const [mode, setMode] = useState<Mode>('revenue')
  const isRevenue = mode === 'revenue'
  const max = isRevenue ? 120000 : 10
  const ticks = isRevenue ? ['0', '300', '600', '900', '1.200'] : ['0', '2,5', '5', '7,5', '10']

  const days = dailySales.map((_, i) => {
    const d = new Date(now)
    d.setDate(d.getDate() - (dailySales.length - 1 - i))
    return d
  })
  const xLabels = [0, 7, 14, 21, 29].map((i) => dayFmt.format(days[i]))

  return (
    <section className="card reveal" style={stagger(5)}>
      <div className="card-head">
        <div>
          <h2>Vendas dos últimos 30 dias</h2>
          <p>
            {xLabels[0]} a {xLabels[4]} · por meio de pagamento
          </p>
        </div>
        <div
          className="segmented"
          role="group"
          aria-label="Medida do gráfico"
          style={stagger(0, { '--n': 2, '--k': isRevenue ? 0 : 1 })}
        >
          <span className="segmented-thumb" aria-hidden="true" />
          <button type="button" aria-pressed={isRevenue} onClick={() => setMode('revenue')}>
            Receita
          </button>
          <button type="button" aria-pressed={!isRevenue} onClick={() => setMode('orders')}>
            Pedidos
          </button>
        </div>
      </div>

      <div className="chart">
        <div className="chart-y num" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <div className="chart-plot">
          <div className="bars" key={mode} role="img" aria-label={`Gráfico de ${isRevenue ? 'receita' : 'pedidos'} por dia`}>
            {dailySales.map((d, i) => {
              const v = isRevenue ? d.cents : d.orders
              return (
                <div
                  key={i}
                  className="bar"
                  style={stagger(i, {
                    '--h': `${((v / max) * 100).toFixed(1)}%`,
                    '--a': (1 - d.pixShare).toFixed(2),
                    '--b': d.pixShare.toFixed(2),
                  })}
                >
                  <span className="seg-a" />
                  <span className="seg-b" />
                  <span className="bar-tip num">
                    {isRevenue ? formatBRL(d.cents) : `${d.orders} pedidos`}
                    <small>{dayFmt.format(days[i])}</small>
                  </span>
                </div>
              )
            })}
          </div>
          <div className="chart-x num" aria-hidden="true">
            {xLabels.map((l) => (
              <span key={l}>{l}</span>
            ))}
          </div>
        </div>
      </div>

      <div className="legend">
        <span>
          <i style={{ background: 'var(--accent)' }} />
          Pix
        </span>
        <span>
          <i style={{ background: 'var(--bar-2)' }} />
          Cartão
        </span>
        <span className="muted" style={{ marginLeft: 'auto' }}>
          Dados de exemplo
        </span>
      </div>
    </section>
  )
}

function ShipToday() {
  const pct = Math.round((shipToday.labeled / shipToday.total) * 100)
  return (
    <section className="card card-dark lift reveal" style={stagger(6)}>
      <div className="card-head soft-text" style={{ fontSize: 13, alignItems: 'center' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span className="live-dot" style={{ background: 'var(--accent-ink)' }} aria-hidden="true" />
          Para enviar hoje
        </span>
        <span>prazo 17h</span>
      </div>
      <div className="big-number">
        <strong className="num">{shipToday.total}</strong>
        <span className="soft-text">pedidos pagos</span>
      </div>
      <div className="meter" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Etiquetas geradas">
        <i style={stagger(0, { '--w': `${pct}%` })} />
      </div>
      <span className="soft-text" style={{ fontSize: 13 }}>
        {shipToday.labeled} de {shipToday.total} já com etiqueta do Melhor Envio
      </span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-sm btn-invert">
          Gerar etiquetas
        </button>
        <button type="button" className="btn btn-sm btn-outline-invert">
          Lista de separação
        </button>
      </div>
    </section>
  )
}

function Payout() {
  const fee = platformFee(grossCents)
  const net = grossCents - fee - asaasFeesCents
  return (
    <section className="card lift reveal" style={stagger(7)}>
      <div className="card-head">
        <h2>Repasse do mês</h2>
      </div>
      <div className="payout num">
        <div>
          <span>Vendas brutas</span>
          <span>{formatBRL(grossCents)}</span>
        </div>
        <div>
          <span>Comissão Opta (2%)</span>
          <span>− {formatBRL(fee)}</span>
        </div>
        <div>
          <span>Taxas do Asaas</span>
          <span>− {formatBRL(asaasFeesCents)}</span>
        </div>
        <div className="total">
          <span>Líquido para a loja</span>
          <span>{formatBRL(net)}</span>
        </div>
      </div>
      <span className="card-note">Comissão de 2% sobre o bruto, retida pelo Asaas a cada venda.</span>
    </section>
  )
}

const statusChip: Record<OrderStatus, string> = {
  Pago: 'chip chip-solid',
  Separando: 'chip chip-outline',
  Enviado: 'chip chip-soft',
  'Aguardando Pix': 'chip chip-dashed',
}

function RecentOrders() {
  return (
    <section className="card reveal" style={stagger(8)}>
      <div className="card-head" style={{ alignItems: 'center' }}>
        <h2>Últimos pedidos</h2>
        <Link viewTransition to="/pedidos" className="btn btn-ghost btn-sm">
          Ver todos
        </Link>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Pedido</th>
              <th>Cliente</th>
              <th>Pagamento</th>
              <th>Status</th>
              <th className="right">Total</th>
            </tr>
          </thead>
          <tbody>
            {recentOrders.map((o, i) => (
              <tr key={o.id} style={stagger(i)}>
                <td style={{ fontWeight: 700 }}>{o.id}</td>
                <td>
                  <span className="cell-person">
                    <span>{o.name}</span>
                    <small>{o.when}</small>
                  </span>
                </td>
                <td>{o.pay}</td>
                <td>
                  <span className={statusChip[o.status]}>{o.status}</span>
                </td>
                <td className="right num" style={{ fontWeight: 650 }}>
                  {formatBRL(o.total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function LowStock() {
  const below = lowStock.filter((s) => s.qty < s.min).length
  return (
    <section className="card reveal" style={stagger(9)}>
      <div className="card-head" style={{ alignItems: 'center' }}>
        <h2>Estoque baixo</h2>
        <span className="chip chip-solid">{below} itens</span>
      </div>
      <div className="rows">
        {lowStock.map((s, i) => {
          const pct = Math.min(100, Math.round((s.qty / s.min) * 100))
          return (
            <div key={s.name} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="row-top">
                <strong>{s.name}</strong>
                <span className="num">{s.qty} un.</span>
              </div>
              <div className={`meter${s.qty >= s.min ? ' muted-fill' : ''}`} aria-hidden="true">
                <i style={stagger(i, { '--w': `${pct}%` })} />
              </div>
              <span className="card-note">{s.variant}</span>
            </div>
          )
        })}
      </div>
      <Link viewTransition to="/estoque" className="link" style={{ alignSelf: 'flex-start' }}>
        Ajustar estoque
      </Link>
    </section>
  )
}

function TopProducts() {
  const best = topProducts[0].revenue
  return (
    <section className="card reveal" style={stagger(10)}>
      <div className="card-head">
        <h2>Mais vendidos no mês</h2>
      </div>
      <div className="rows">
        {topProducts.map((t, i) => (
          <div key={t.name} className="top-row">
            <div className="name">
              <strong>{t.name}</strong>
              <div className="meter" aria-hidden="true">
                <i style={stagger(i, { '--w': `${Math.round((t.revenue / best) * 100)}%` })} />
              </div>
            </div>
            <span className="units muted num" style={{ textAlign: 'right' }}>
              {t.units} un.
            </span>
            <span className="num" style={{ textAlign: 'right', fontWeight: 650, whiteSpace: 'nowrap' }}>
              {formatBRL(t.revenue)}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}
