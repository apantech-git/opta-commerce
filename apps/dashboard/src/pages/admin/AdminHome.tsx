import { formatBRL } from '@opta/shared'
import { useState } from 'react'
import { Link } from 'react-router'
import { BarChart } from '../../components/BarChart.tsx'
import { Icon } from '../../components/Icon.tsx'
import { Stat } from '../../components/Stat.tsx'
import { type AdminOverview, adminOverview, delta, paymentsChip, paymentsLabel } from '../../lib/admin.ts'
import { firstName, usePlatformSession } from '../../lib/auth.ts'
import { stagger } from '../../lib/motion.ts'
import { whenLabel } from '../../lib/orders.ts'
import { useLoad } from '../../lib/useLoad.ts'

const intFmt = new Intl.NumberFormat('pt-BR')
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const dayFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' })
const brl = (v: number) => formatBRL(Math.round(v))

function greeting(hour: number) {
  if (hour < 12) return 'Bom dia'
  if (hour < 18) return 'Boa tarde'
  return 'Boa noite'
}

/** "+12,4% vs. 30 dias anteriores", ou o motivo de não haver comparação. */
function versus(now: number, before: number) {
  const d = delta(now, before)
  if (d == null) return now ? 'sem vendas nos 30 dias anteriores' : 'nenhuma venda ainda'
  return `${d > 0 ? '+' : ''}${d.toLocaleString('pt-BR')}% vs. 30 dias anteriores`
}

/** Visão geral da Opta: lojas parceiras, vendas nelas, a comissão e o que pede atenção. */
export function AdminHome() {
  const session = usePlatformSession()
  const [now] = useState(() => new Date())
  const { data, error } = useLoad('overview', adminOverview, 'Não foi possível carregar a visão geral.')
  const s = data?.stores
  const sales = data?.sales

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>
            {greeting(now.getHours())}, {firstName(session?.user.name ?? '')}
          </h1>
          <p>
            {s
              ? `${s.total === 1 ? '1 loja parceira' : `${intFmt.format(s.total)} lojas parceiras`}, ${s.selling} vendendo nos últimos 30 dias`
              : 'Visão da Opta sobre as lojas parceiras'}
          </p>
        </div>
        <div className="page-head-actions">
          <Link viewTransition to="/admin/lojas" className="btn btn-primary">
            Ver lojas
          </Link>
        </div>
      </div>

      {error && (
        <div className="form-alert" role="alert" style={{ marginBottom: 18 }}>
          <Icon name="alert" size={18} />
          {error}
        </div>
      )}

      <div className="grid grid-kpi stat-row">
        <Stat
          i={1}
          icon="store"
          label="Lojas parceiras"
          value={s?.total ?? null}
          note={s ? `${s.new30} novas em 30 dias${s.suspended ? `, ${s.suspended} suspensa${s.suspended > 1 ? 's' : ''}` : ''}` : undefined}
        />
        <Stat
          i={2}
          icon="bag"
          label="Vendas nas lojas (30 dias)"
          value={sales?.gmv30Cents ?? null}
          format={brl}
          note={sales ? versus(sales.gmv30Cents, sales.prevGmv30Cents) : undefined}
        />
        <Stat
          i={3}
          icon="money"
          label="Comissão da Opta (30 dias)"
          value={sales?.fee30Cents ?? null}
          format={brl}
          note={sales ? `${formatBRL(sales.feeCents)} desde o início` : undefined}
        />
        <Stat
          i={4}
          icon="truck"
          label="Pedidos pagos (30 dias)"
          value={sales?.orders30 ?? null}
          note={sales ? `${intFmt.format(sales.toShip)} esperando envio nas lojas` : undefined}
        />
      </div>

      <div className="grid grid-main">
        <SalesCard data={data} />
        <AttentionCard data={data} />
      </div>

      <div className="grid admin-grid-3">
        <FunnelCard data={data} />
        <TopCard data={data} />
        <NewestCard data={data} now={now} />
      </div>
    </>
  )
}

function Loading() {
  return (
    <div className="loading-block">
      <span className="spinner" aria-label="Carregando" />
    </div>
  )
}

function SalesCard({ data }: { data: AdminOverview | null }) {
  const days = data?.days ?? []
  const label = (date: string) => dayFmt.format(new Date(`${date}T00:00:00Z`))
  const xLabels = days.length ? [0, 7, 14, 21, 29].map((i) => label(days[i]!.date)) : []
  return (
    <section className="card reveal" style={stagger(5)}>
      <div className="card-head">
        <div>
          <h2>Vendas nas lojas, últimos 30 dias</h2>
          <p>Pedidos pagos de todas as lojas, por dia</p>
        </div>
      </div>
      {!data ? (
        <Loading />
      ) : (
        <BarChart
          label="Vendas por dia nas lojas parceiras"
          points={days.map((d) => ({
            key: d.date,
            value: d.cents,
            tip: formatBRL(d.cents),
            sub: `${label(d.date)}, ${d.orders} ${d.orders === 1 ? 'pedido' : 'pedidos'}, ${formatBRL(d.feeCents)} de comissão`,
          }))}
          xLabels={xLabels}
          yFormat={(v) => compact.format(v / 100)}
        />
      )}
      {data && (
        <div className="legend">
          <span>
            <i style={{ background: 'var(--accent)' }} />
            Vendas pagas (em reais)
          </span>
          <span className="muted" style={{ marginLeft: 'auto' }}>
            {formatBRL(data.sales.gmvCents)} vendidos desde o início
          </span>
        </div>
      )}
    </section>
  )
}

function AttentionCard({ data }: { data: AdminOverview | null }) {
  const items = data?.attention ?? []
  return (
    <section className="card reveal" style={stagger(6)}>
      <div className="card-head" style={{ alignItems: 'center' }}>
        <h2>Pedem atenção</h2>
        {items.length > 0 && <span className="chip chip-solid">{items.length}</span>}
      </div>
      {!data ? (
        <Loading />
      ) : items.length === 0 ? (
        <div className="admin-empty">
          <span className="notif-empty-icon">
            <Icon name="check" size={20} strokeWidth={2.4} />
          </span>
          <strong>Tudo em dia</strong>
          <span className="muted">Nenhuma loja com conta recusada, pedidos parados ou configuração esquecida.</span>
        </div>
      ) : (
        <ul className="admin-alerts">
          {items.slice(0, 6).map((a, i) => (
            <li key={`${a.store.id}:${a.kind}`} style={stagger(i)}>
              <span className="notif-icon" aria-hidden="true" data-strong={a.kind === 'suspended' || a.kind === 'payments-rejected' || undefined}>
                <Icon name={a.kind === 'ship-late' ? 'truck' : a.kind.startsWith('payments') ? 'card' : a.kind === 'suspended' ? 'lock' : 'store'} size={16} />
              </span>
              <div>
                <Link viewTransition to={`/admin/lojas/${a.store.id}`} className="admin-alert-store">
                  {a.store.name}
                </Link>
                <strong>{a.title}</strong>
                <p>{a.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {items.length > 6 && (
        <Link viewTransition to="/admin/lojas?status=attention" className="link" style={{ alignSelf: 'flex-start' }}>
          Ver as {items.length} pendências
        </Link>
      )}
    </section>
  )
}

/** Do cadastro à venda: quantas lojas passaram de cada etapa. */
function FunnelCard({ data }: { data: AdminOverview | null }) {
  const s = data?.stores
  const steps = s
    ? [
        { label: 'Cadastradas', value: s.total },
        { label: 'Configuração completa', value: s.setupDone },
        { label: 'Pagamentos aprovados', value: s.paymentsApproved },
        { label: 'Vendendo (30 dias)', value: s.selling },
      ]
    : []
  return (
    <section className="card reveal" style={stagger(7)}>
      <div className="card-head">
        <div>
          <h2>Do cadastro à venda</h2>
          <p>Quantas lojas chegaram a cada etapa</p>
        </div>
      </div>
      {!s ? (
        <Loading />
      ) : (
        <div className="rows">
          {steps.map((st, i) => (
            <div key={st.label} className="admin-funnel-row">
              <div className="row-top">
                <span>{st.label}</span>
                <span className="num">
                  <strong>{st.value}</strong>
                  {i > 0 && s.total > 0 && <span className="muted"> · {Math.round((st.value / s.total) * 100)}%</span>}
                </span>
              </div>
              <div className="meter" aria-hidden="true">
                <i style={stagger(i, { '--w': `${s.total ? Math.max(st.value ? 3 : 0, Math.round((st.value / s.total) * 100)) : 0}%` })} />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function TopCard({ data }: { data: AdminOverview | null }) {
  const top = data?.top ?? []
  const best = top[0]?.gmv30Cents ?? 0
  return (
    <section className="card reveal" style={stagger(8)}>
      <div className="card-head">
        <div>
          <h2>Mais vendem</h2>
          <p>Vendas pagas nos últimos 30 dias</p>
        </div>
      </div>
      {!data ? (
        <Loading />
      ) : top.length === 0 ? (
        <p className="muted">Nenhuma venda nos últimos 30 dias.</p>
      ) : (
        <div className="rows">
          {top.map((t, i) => (
            <div key={t.id} className="top-row">
              <div className="name">
                <Link viewTransition to={`/admin/lojas/${t.id}`}>
                  <strong>{t.name}</strong>
                </Link>
                <div className="meter" aria-hidden="true">
                  <i style={stagger(i, { '--w': `${Math.round((t.gmv30Cents / best) * 100)}%` })} />
                </div>
              </div>
              <span className="units muted num" style={{ textAlign: 'right' }}>
                {t.orders30} ped.
              </span>
              <span className="num" style={{ textAlign: 'right', fontWeight: 650, whiteSpace: 'nowrap' }}>
                {formatBRL(t.gmv30Cents)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function NewestCard({ data, now }: { data: AdminOverview | null; now: Date }) {
  const list = data?.newest ?? []
  return (
    <section className="card reveal" style={stagger(9)}>
      <div className="card-head">
        <div>
          <h2>Lojas novas</h2>
          <p>As últimas que entraram na Opta</p>
        </div>
      </div>
      {!data ? (
        <Loading />
      ) : list.length === 0 ? (
        <p className="muted">Nenhuma loja cadastrada ainda.</p>
      ) : (
        <ul className="admin-newest">
          {list.map((n) => (
            <li key={n.id}>
              <div>
                <Link viewTransition to={`/admin/lojas/${n.id}`}>
                  <strong>{n.name}</strong>
                </Link>
                <small>
                  {n.owner?.name ?? 'Sem dona'} · {whenLabel(n.createdAt, now)}
                </small>
              </div>
              <span className="admin-newest-meta">
                <span className="num muted" title="Passos da configuração feitos">
                  {n.setup.done}/{n.setup.total}
                </span>
                <span className={paymentsChip[n.payments]}>{paymentsLabel[n.payments]}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
