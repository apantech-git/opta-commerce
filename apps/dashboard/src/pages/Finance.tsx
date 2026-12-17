import { formatBRL } from '@opta/shared'
import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Pager } from '../components/Pager.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { ApiError } from '../lib/api.ts'
import { useSession } from '../lib/auth.ts'
import type { Page } from '../lib/catalog.ts'
import {
  axisBRL,
  change,
  changeLabel,
  type FinanceDay,
  type FinanceOverview,
  type FinanceTotals,
  getFinance,
  isMonth,
  listSales,
  monthLabel,
  monthTick,
  monthTitle,
  niceScale,
  pctLabel,
  type SaleRow,
  type SalesSort,
  type SalesStatus,
  shiftMonth,
  thisMonth,
  weekdayLong,
  weekdayShort,
} from '../lib/finance.ts'
import { stagger, useCountUp } from '../lib/motion.ts'
import { orderStatusChip, orderStatusLabel, type PaymentMethod, paymentLabel } from '../lib/orders.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'

const intFmt = new Intl.NumberFormat('pt-BR')
const dayTime = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
const dayLong = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/** Barras do primeiro e do último terço abrem a dica para dentro do gráfico. */
const edge = (i: number, n: number) => (i < n / 3 ? 'start' : i >= (n * 2) / 3 ? 'end' : undefined)

/** Faturamento, vendas detalhadas e gráficos do mês. Só para o dono da loja. */
export function Finance() {
  const session = useSession()
  if (session && session.role !== 'owner') {
    return (
      <div className="empty reveal" style={stagger(0)}>
        <span className="empty-icon">
          <Icon name="lock" size={26} />
        </span>
        <h2>Financeiro é só para o dono da loja</h2>
        <p>Peça para quem administra a loja se precisar de algum número de vendas.</p>
      </div>
    )
  }
  return <FinancePage />
}

function FinancePage() {
  const [params, setParams] = useSearchParams()
  const now = thisMonth()
  const raw = params.get('mes')
  const month = isMonth(raw) && raw <= now ? raw : now

  const { data, error } = useLoad<FinanceOverview>(month, () => getFinance(month), 'Não foi possível carregar o financeiro.')

  function update(next: Record<string, string>) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true })
  }
  const goMonth = (m: string) => update({ mes: m === now ? '' : m, pagina: '' })

  const first = data?.firstMonth ?? null
  const canBack = !first || month > first

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Financeiro</h1>
          <p>Faturamento, vendas e o que fica para a loja, mês a mês.</p>
        </div>
        <div className="page-head-actions">
          <div className="month-step" role="group" aria-label="Mês">
            <button type="button" className="btn btn-ghost btn-icon" disabled={!canBack} onClick={() => goMonth(shiftMonth(month, -1))} aria-label="Mês anterior">
              <Icon name="arrowLeft" size={16} strokeWidth={2.2} />
            </button>
            <strong aria-live="polite">{monthTitle(month)}</strong>
            <button type="button" className="btn btn-ghost btn-icon" disabled={month >= now} onClick={() => goMonth(shiftMonth(month, 1))} aria-label="Próximo mês">
              <Icon name="arrowRight" size={16} strokeWidth={2.2} />
            </button>
          </div>
          {month !== now && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => goMonth(now)}>
              Mês atual
            </button>
          )}
        </div>
      </div>

      {error ? (
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {error}
        </div>
      ) : (
        <Overview key={month} month={month} data={data} onPickMonth={goMonth} />
      )}

      <Sales month={month} params={params} update={update} />
    </>
  )
}

// ---------- Números e gráficos ----------

function Overview({ month, data, onPickMonth }: { month: string; data: FinanceOverview | null; onPickMonth: (m: string) => void }) {
  const c = data?.current
  return (
    <>
      <Hero month={month} data={data} />
      <Statement month={month} data={data} />
      <DailyChart month={month} days={data?.days ?? null} partial={!!data?.partial} />

      <div className="grid fin-grid-2">
        <YearChart month={month} year={data?.year ?? null} first={data?.firstMonth ?? null} onPick={onPickMonth} />
        <Payments c={c ?? null} installments={data?.installments ?? null} />
      </div>

      <div className="grid fin-grid-3">
        <Weekdays week={data?.week ?? null} />
        <TopProducts items={data?.topProducts ?? null} gross={c?.productsCents ?? 0} />
        <OffBooks c={c ?? null} month={month} />
      </div>
    </>
  )
}

/** Largura do elemento, acompanhando o redimensionamento. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

/** Faixa do topo: o faturamento do mês em destaque, os outros números em linha e o acumulado. */
function Hero({ month, data }: { month: string; data: FinanceOverview | null }) {
  const c = data?.current
  const p = data?.previous
  const prevName = monthLabel(shiftMonth(month, -1))
  const vs = data?.partial ? `os mesmos dias de ${prevName}` : prevName
  const shown = useCountUp(c?.grossCents ?? 0, 900, 120)
  const d = c && p ? change(c.grossCents, p.grossCents) : null
  const facts =
    c && p
      ? [
          { label: 'Líquido estimado', value: formatBRL(c.netCents), d: change(c.netCents, p.netCents) },
          { label: 'Vendas', value: intFmt.format(c.orders), d: change(c.orders, p.orders) },
          { label: 'Ticket médio', value: formatBRL(c.avgTicketCents), d: change(c.avgTicketCents, p.avgTicketCents) },
          { label: 'Clientes', value: intFmt.format(c.customers), d: change(c.customers, p.customers) },
        ]
      : []
  return (
    <section className="card fin-hero reveal" style={stagger(1)}>
      <div className="fin-hero-main">
        <span className="fin-eyebrow">Faturamento bruto · {monthTitle(month)}</span>
        <strong className="fin-hero-value num" aria-label={c ? formatBRL(c.grossCents) : 'carregando'}>
          {c ? formatBRL(Math.round(shown)) : '—'}
        </strong>
        <span className="fin-hero-delta">
          {!c ? (
            'Carregando…'
          ) : d == null ? (
            `Sem vendas em ${prevName} para comparar`
          ) : (
            <>
              <b data-dir={d >= 0 ? 'up' : 'down'}>{changeLabel(d)}</b> em relação a {vs}
            </>
          )}
        </span>
        <dl className="fin-facts">
          {facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd className="num">{f.value}</dd>
              {f.d != null && <small className="num">{changeLabel(f.d)}</small>}
            </div>
          ))}
        </dl>
      </div>
      <PaceChart month={month} days={data?.days ?? null} previous={data?.previousDays ?? null} />
    </section>
  )
}

const cumulative = (values: number[]) => {
  let s = 0
  return values.map((v) => (s += v))
}

/** Linha do acumulado do mês contra o acumulado do mês anterior. */
function PaceChart({ month, days, previous }: { month: string; days: FinanceDay[] | null; previous: number[] | null }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const prevMonth = shiftMonth(month, -1)
  const ready = days && previous && width > 0

  const H = 200
  const padT = 14
  const padB = 24
  const padR = 92
  const cur = days ? cumulative(days.filter((d) => !d.future).map((d) => d.cents)) : []
  const prev = previous ? cumulative(previous) : []
  const n = Math.max(days?.length ?? 0, prev.length, 2)
  const top = niceScale(Math.max(cur.at(-1) ?? 0, prev.at(-1) ?? 0))[4] || 1
  const plotW = Math.max(0, width - padR)
  const x = (i: number) => (i / (n - 1)) * plotW
  const y = (v: number) => padT + (1 - v / top) * (H - padT - padB)
  const line = (pts: number[]) => pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const area = cur.length > 1 ? `${line(cur)}L${x(cur.length - 1).toFixed(1)},${y(0)}L0,${y(0)}Z` : ''

  // Nomes nas pontas só quando não se encostam; senão, a legenda dá conta.
  const curEnd = cur.length ? { x: x(cur.length - 1), y: y(cur.at(-1)!) } : null
  const prevEnd = prev.length ? { x: x(prev.length - 1), y: y(prev.at(-1)!) } : null
  const apart = !curEnd || !prevEnd || Math.abs(curEnd.y - prevEnd.y) > 30 || Math.abs(curEnd.x - prevEnd.x) > 90

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - box.left) / box.width) * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }
  const hv = hover != null ? { cur: cur[hover], prev: prev[hover] } : null

  return (
    <div className="fin-pace">
      <div className="fin-pace-head">
        <span>Acumulado no mês</span>
        <div className="legend">
          <span>
            <i className="fin-key" data-series="cur" />
            {monthLabel(month)}
          </span>
          <span>
            <i className="fin-key" data-series="prev" />
            {monthLabel(prevMonth)}
          </span>
        </div>
      </div>
      <div className="fin-pace-plot" ref={ref}>
        {!ready ? (
          <Loading />
        ) : (
          <>
            <svg width={width} height={H} role="img" aria-label={`Acumulado de ${monthLabel(month)}: ${formatBRL(cur.at(-1) ?? 0)}; ${monthLabel(prevMonth)} fechou em ${formatBRL(prev.at(-1) ?? 0)}`}>
              {[0, 1, 2, 3, 4].map((k) => {
                const v = (top / 4) * k
                return (
                  <g key={k} className="fin-pace-grid">
                    <line x1={0} x2={plotW} y1={y(v)} y2={y(v)} />
                    {k > 0 && (
                      <text x={0} y={y(v) - 5}>
                        {axisBRL(v)}
                      </text>
                    )}
                  </g>
                )
              })}
              {[1, 10, 20, n].map((dday) => (
                <text key={dday} className="fin-pace-x" x={x(dday - 1)} y={H - 6} textAnchor={dday === 1 ? 'start' : dday === n ? 'end' : 'middle'}>
                  {dday}
                </text>
              ))}
              <path className="fin-pace-prev" d={line(prev)} />
              {area && <path className="fin-pace-area" d={area} />}
              <path className="fin-pace-cur" d={line(cur)} />
              {prevEnd && <circle className="fin-pace-dot" data-series="prev" cx={prevEnd.x} cy={prevEnd.y} r={4} />}
              {curEnd && <circle className="fin-pace-dot" data-series="cur" cx={curEnd.x} cy={curEnd.y} r={5} />}
              {apart && prevEnd && (
                <text className="fin-pace-end" x={prevEnd.x + 10} y={prevEnd.y + 4}>
                  {axisBRL(prev.at(-1)!)}
                </text>
              )}
              {apart && curEnd && (
                <text className="fin-pace-end strong" x={curEnd.x + 10} y={curEnd.y + 4}>
                  {axisBRL(cur.at(-1)!)}
                </text>
              )}
              {hover != null && (
                <g className="fin-pace-cross">
                  <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} />
                  {hv?.prev != null && <circle className="fin-pace-dot" data-series="prev" cx={x(hover)} cy={y(hv.prev)} r={4} />}
                  {hv?.cur != null && <circle className="fin-pace-dot" data-series="cur" cx={x(hover)} cy={y(hv.cur)} r={5} />}
                </g>
              )}
              <rect className="fin-pace-hit" x={0} y={0} width={plotW} height={H} onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
            </svg>
            {hover != null && (
              <div className="fin-pace-tip num" style={{ left: Math.min(Math.max(x(hover), 90), plotW - 90) }}>
                <strong>Até o dia {hover + 1}</strong>
                <span>
                  <i className="fin-key" data-series="cur" />
                  {monthLabel(month)}: {hv?.cur != null ? formatBRL(hv.cur) : '—'}
                </span>
                <span>
                  <i className="fin-key" data-series="prev" />
                  {monthLabel(prevMonth)}: {hv?.prev != null ? formatBRL(hv.prev) : '—'}
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Do bruto ao líquido: a conta do mês em uma faixa, da esquerda para a direita. */
function Statement({ month, data }: { month: string; data: FinanceOverview | null }) {
  const c = data?.current
  const days = data?.days
  // Projeção simples: média por dia corrido até hoje × dias do mês.
  const elapsed = days?.filter((d) => !d.future).length ?? 0
  const projection = data?.partial && c && elapsed >= 3 && days ? Math.round((c.grossCents / elapsed) * days.length) : null
  const steps = c
    ? [
        { op: '', label: 'Produtos vendidos', cents: c.productsCents },
        { op: '−', label: c.couponOrders ? `Descontos · ${c.couponOrders} com cupom` : 'Descontos', cents: c.discountCents },
        { op: '+', label: 'Frete cobrado', cents: c.shippingCents },
        { op: '=', label: 'Faturamento bruto', cents: c.grossCents, kind: 'sub' },
        { op: '−', label: 'Comissão Opta (2%)', cents: c.platformFeeCents },
        { op: '−', label: 'Comissão de parceiros', cents: c.partnerCommissionCents },
        { op: '=', label: 'Líquido estimado', cents: c.netCents, kind: 'total' },
      ]
    : []
  return (
    <section className="card fin-statement reveal" style={stagger(2)}>
      <div className="card-head">
        <div>
          <h2>Do bruto ao líquido</h2>
          <p>Como o dinheiro de {monthLabel(month)} chega na loja. Taxas do Pix e do cartão ainda não entram nesta conta.</p>
        </div>
        {projection != null && (
          <span className="fin-projection">
            No ritmo atual, o mês fecha perto de <strong className="num">{formatBRL(projection)}</strong>
          </span>
        )}
      </div>
      {!c ? (
        <Loading />
      ) : (
        <ol className="fin-steps">
          {steps.map((s, i) => (
            <li key={s.label} data-kind={s.kind} style={stagger(i)}>
              {s.op && (
                <span className="fin-op" aria-hidden="true">
                  {s.op}
                </span>
              )}
              <span className="fin-step-label">{s.label}</span>
              <strong className="num">{formatBRL(s.cents)}</strong>
              {s.kind === 'total' && c.grossCents > 0 && <small>{pctLabel((c.netCents / c.grossCents) * 100)} do bruto</small>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function Loading() {
  return (
    <div className="loading-block">
      <span className="spinner" aria-label="Carregando" />
    </div>
  )
}

type DayMode = 'revenue' | 'orders'

function DailyChart({ month, days, partial }: { month: string; days: FinanceDay[] | null; partial: boolean }) {
  const [mode, setMode] = useState<DayMode>('revenue')
  const revenue = mode === 'revenue'
  const value = (d: FinanceDay) => (revenue ? d.cents : d.orders)
  const max = days ? Math.max(...days.map(value)) : 0
  const ticks = revenue ? niceScale(max) : niceScale(Math.max(max, 4)).map(Math.ceil)
  const top = ticks[4] || 1
  const best = days?.reduce<FinanceDay | null>((b, d) => (d.cents > (b?.cents ?? 0) ? d : b), null)
  const last = days?.length ?? 30
  const labelDays = new Set([1, 5, 10, 15, 20, 25, last])

  return (
    <section className="card reveal" style={stagger(5)}>
      <div className="card-head">
        <div>
          <h2>Faturamento por dia</h2>
          <p>
            {monthTitle(month)}
            {partial ? ' · até hoje' : ''}
            {best ? ` · melhor dia: ${dayLong.format(new Date(`${best.date}T12:00:00Z`))}, ${formatBRL(best.cents)}` : ''}
          </p>
        </div>
        <Segmented
          label="Medida do gráfico"
          options={[
            { value: 'revenue', label: 'Receita' },
            { value: 'orders', label: 'Vendas' },
          ]}
          value={mode}
          onChange={setMode}
        />
      </div>

      {!days ? (
        <Loading />
      ) : (
        <>
          <div className="chart">
            <div className="chart-y num" aria-hidden="true">
              {ticks.map((t) => (
                <span key={t}>{revenue ? axisBRL(t) : intFmt.format(t)}</span>
              ))}
            </div>
            <div className="chart-plot">
              <div className="bars fin-days" key={mode} role="img" aria-label={`${revenue ? 'Receita' : 'Vendas'} por dia em ${monthTitle(month)}`}>
                {days.map((d, i) => {
                  const v = value(d)
                  const pix = d.cents ? d.pixCents / d.cents : 1
                  return (
                    <div
                      key={d.date}
                      className="bar"
                      data-top={revenue && d.cardCents > 0 ? 'a' : 'b'}
                      data-align={edge(i, days.length)}
                      data-future={d.future || undefined}
                      data-empty={!v || undefined}
                      style={stagger(i, {
                        '--h': `${((v / top) * 100).toFixed(1)}%`,
                        '--a': revenue ? (1 - pix).toFixed(3) : '0',
                        '--b': revenue ? pix.toFixed(3) : '1',
                      })}
                    >
                      <span className="seg-a" />
                      <span className="seg-b" />
                      {!d.future && (
                        <span className="bar-tip num">
                          {revenue ? formatBRL(d.cents) : `${d.orders} ${d.orders === 1 ? 'venda' : 'vendas'}`}
                          <small>
                            {dayLong.format(new Date(`${d.date}T12:00:00Z`))}
                            {revenue && d.cents > 0 ? ` · Pix ${formatBRL(d.pixCents)} · Cartão ${formatBRL(d.cardCents)}` : ''}
                            {!revenue && d.orders > 0 ? ` · ${formatBRL(d.cents)}` : ''}
                          </small>
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
              <div className="fin-x num" aria-hidden="true">
                {days.map((d, i) => (
                  <span key={d.date}>{labelDays.has(i + 1) ? i + 1 : ''}</span>
                ))}
              </div>
            </div>
          </div>
          {revenue ? (
            <div className="legend">
              <span>
                <i style={{ background: 'var(--accent)' }} />
                Pix
              </span>
              <span>
                <i style={{ background: 'var(--bar-2)' }} />
                Cartão
              </span>
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}

function YearChart({
  month,
  year,
  first,
  onPick,
}: {
  month: string
  year: FinanceOverview['year'] | null
  first: string | null
  onPick: (m: string) => void
}) {
  const max = year ? Math.max(...year.map((m) => m.cents)) : 0
  const ticks = niceScale(max)
  const top = ticks[4] || 1
  const total = year?.reduce((s, m) => s + m.cents, 0) ?? 0
  return (
    <section className="card reveal" style={stagger(7)}>
      <div className="card-head">
        <div>
          <h2>Últimos 12 meses</h2>
          <p>{year ? `${formatBRL(total)} faturados no período · clique num mês para abrir` : 'Carregando…'}</p>
        </div>
      </div>
      {!year ? (
        <Loading />
      ) : (
        <div className="chart fin-year-chart">
          <div className="chart-y num" aria-hidden="true">
            {ticks.map((t) => (
              <span key={t}>{axisBRL(t)}</span>
            ))}
          </div>
          <div className="chart-plot">
            <div className="bars fin-months" role="list" aria-label="Faturamento por mês">
              {year.map((m, i) => {
                const before = !!first && m.month < first
                return (
                  <button
                    key={m.month}
                    type="button"
                    role="listitem"
                    className="bar"
                    data-current={m.month === month || undefined}
                    data-align={edge(i, year.length)}
                    data-empty={!m.cents || undefined}
                    disabled={before}
                    onClick={() => onPick(m.month)}
                    aria-label={`${monthTitle(m.month)}: ${formatBRL(m.cents)} em ${m.orders} vendas`}
                    style={stagger(i, { '--h': `${((m.cents / top) * 100).toFixed(1)}%`, '--a': '0', '--b': '1' })}
                  >
                    <span className="seg-a" />
                    <span className="seg-b" />
                    <span className="bar-tip num">
                      {formatBRL(m.cents)}
                      <small>
                        {monthTitle(m.month)} · {m.orders} {m.orders === 1 ? 'venda' : 'vendas'} · líquido {formatBRL(m.netCents)}
                      </small>
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="fin-x num" aria-hidden="true">
              {year.map((m) => (
                <span key={m.month} data-current={m.month === month || undefined}>
                  {monthTick(m.month, month)}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function Payments({ c, installments }: { c: FinanceTotals | null; installments: FinanceOverview['installments'] | null }) {
  const total = c ? c.pix.cents + c.card.cents : 0
  const pix = total ? c!.pix.cents / total : 0
  const parts = c
    ? [
        { key: 'pix', name: 'Pix', ...c.pix, share: pix },
        { key: 'card', name: 'Cartão', ...c.card, share: total ? 1 - pix : 0 },
      ]
    : []
  const maxInst = Math.max(1, ...(installments ?? []).map((r) => r.cents))
  return (
    <section className="card reveal" style={stagger(8)}>
      <div className="card-head">
        <div>
          <h2>Meios de pagamento</h2>
          <p>Quanto entrou por Pix e por cartão</p>
        </div>
      </div>
      {!c ? (
        <Loading />
      ) : total === 0 ? (
        <p className="muted" style={{ fontSize: 14 }}>
          Nenhuma venda no mês.
        </p>
      ) : (
        <>
          <div className="fin-split" role="img" aria-label={parts.map((x) => `${x.name}: ${formatBRL(x.cents)} (${pctLabel(x.share * 100)})`).join(', ')}>
            {parts
              .filter((x) => x.cents > 0)
              .map((x, i) => (
                <span key={x.key} data-part={x.key} style={stagger(i, { '--w': `${(x.share * 100).toFixed(2)}%` })} title={`${x.name}: ${formatBRL(x.cents)}`}>
                  {x.share >= 0.12 ? pctLabel(x.share * 100) : ''}
                </span>
              ))}
          </div>
          <ul className="fin-legend">
            {parts.map((x) => (
              <li key={x.key}>
                <i data-part={x.key} />
                <span>
                  {x.name}
                  <small>
                    {x.orders} {x.orders === 1 ? 'venda' : 'vendas'} · ticket {formatBRL(x.orders ? Math.round(x.cents / x.orders) : 0)}
                  </small>
                </span>
                <strong className="num">{formatBRL(x.cents)}</strong>
              </li>
            ))}
          </ul>
          {installments && installments.length > 0 && (
            <div className="fin-rows">
              <span className="fin-rows-title">Cartão por parcelas</span>
              {installments.map((r, i) => (
                <div key={r.installments} className="fin-row">
                  <span>{r.installments === 1 ? 'À vista' : `${r.installments}x`}</span>
                  <span className="fin-track">
                    <i style={stagger(i, { '--w': `${((r.cents / maxInst) * 100).toFixed(1)}%` })} />
                  </span>
                  <span className="num">{formatBRL(r.cents)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}

function Weekdays({ week }: { week: FinanceOverview['week'] | null }) {
  const max = Math.max(1, ...(week ?? []).map((w) => w.cents))
  const best = week?.reduce((b, w) => (w.cents > b.cents ? w : b), week[0])
  return (
    <section className="card reveal" style={stagger(9)}>
      <div className="card-head">
        <div>
          <h2>Dias da semana</h2>
          <p>{best && best.cents > 0 ? `Vende mais na ${weekdayLong[best.weekday]}` : 'Faturamento por dia da semana'}</p>
        </div>
      </div>
      {!week ? (
        <Loading />
      ) : (
        <div className="fin-rows">
          {week.map((w, i) => (
            <div key={w.weekday} className="fin-row" title={`${w.orders} ${w.orders === 1 ? 'venda' : 'vendas'}`}>
              <span>{weekdayShort[w.weekday]}</span>
              <span className="fin-track">
                <i style={stagger(i, { '--w': `${((w.cents / max) * 100).toFixed(1)}%` })} />
              </span>
              <span className="num">{formatBRL(w.cents)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function TopProducts({ items, gross }: { items: FinanceOverview['topProducts'] | null; gross: number }) {
  const max = Math.max(1, ...(items ?? []).map((p) => p.cents))
  return (
    <section className="card reveal" style={stagger(10)}>
      <div className="card-head">
        <div>
          <h2>Produtos que mais faturaram</h2>
          <p>Valor dos itens, antes de descontos e frete</p>
        </div>
      </div>
      {!items ? (
        <Loading />
      ) : items.length === 0 ? (
        <p className="muted" style={{ fontSize: 14 }}>
          Nenhuma venda no mês.
        </p>
      ) : (
        <ol className="fin-top">
          {items.map((p, i) => (
            <li key={p.productId} style={stagger(i)}>
              <span className="fin-top-rank num">{i + 1}</span>
              <div>
                <Link viewTransition to={`/produtos/${p.productId}`} className="fin-top-name">
                  {p.name}
                </Link>
                <span className="fin-track">
                  <i style={stagger(i, { '--w': `${((p.cents / max) * 100).toFixed(1)}%` })} />
                </span>
              </div>
              <span className="fin-top-value num">
                {formatBRL(p.cents)}
                <small>
                  {p.quantity} un. · {gross ? pctLabel((p.cents / gross) * 100) : '—'}
                </small>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/** O que não entrou no faturamento: cancelados e Pix que não foi pago. */
function OffBooks({ c, month }: { c: FinanceTotals | null; month: string }) {
  return (
    <section className="card reveal" style={stagger(11)}>
      <div className="card-head">
        <div>
          <h2>Fora da conta</h2>
          <p>Pedidos de {monthLabel(month)} que não viraram faturamento</p>
        </div>
      </div>
      {!c ? (
        <Loading />
      ) : (
        <div className="fin-off">
          <Link viewTransition to={`/financeiro?${new URLSearchParams({ ...(month !== thisMonth() ? { mes: month } : {}), vendas: 'canceled' })}#vendas`}>
            <span className="chip chip-struck">Cancelados</span>
            <strong className="num">{formatBRL(c.canceled.cents)}</strong>
            <small>
              {c.canceled.orders} {c.canceled.orders === 1 ? 'pedido' : 'pedidos'}
              {c.orders + c.canceled.orders ? ` · ${pctLabel((c.canceled.orders / (c.orders + c.canceled.orders)) * 100)} dos pedidos` : ''}
            </small>
          </Link>
          <Link viewTransition to={`/financeiro?${new URLSearchParams({ ...(month !== thisMonth() ? { mes: month } : {}), vendas: 'pending' })}#vendas`}>
            <span className="chip chip-dashed">Aguardando pagamento</span>
            <strong className="num">{formatBRL(c.pending.cents)}</strong>
            <small>
              {c.pending.orders} {c.pending.orders === 1 ? 'pedido' : 'pedidos'} · entram quando o pagamento cair
            </small>
          </Link>
          <div className="fin-off-note">
            <span className="num">{intFmt.format(c.items)}</span> itens vendidos para <span className="num">{intFmt.format(c.customers)}</span>{' '}
            {c.customers === 1 ? 'cliente' : 'clientes'}
          </div>
        </div>
      )}
    </section>
  )
}

// ---------- Vendas do mês, uma a uma ----------

const statusTabs: { value: SalesStatus; label: string }[] = [
  { value: 'sold', label: 'Vendas' },
  { value: 'pending', label: 'Aguardando' },
  { value: 'canceled', label: 'Canceladas' },
]
const methodTabs: { value: '' | PaymentMethod; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'pix', label: 'Pix' },
  { value: 'card', label: 'Cartão' },
]
const sortTabs: { value: SalesSort; label: string }[] = [
  { value: 'recent', label: 'Recentes' },
  { value: 'highest', label: 'Maior valor' },
  { value: 'oldest', label: 'Antigas' },
]

function Sales({ month, params, update }: { month: string; params: URLSearchParams; update: (n: Record<string, string>) => void }) {
  const navigate = useNavigate()
  const status = (statusTabs.find((t) => t.value === params.get('vendas'))?.value ?? 'sold') as SalesStatus
  const method = (methodTabs.find((t) => t.value === params.get('pagamento'))?.value ?? '') as '' | PaymentMethod
  const sort = (sortTabs.find((t) => t.value === params.get('ordem'))?.value ?? 'recent') as SalesSort
  const page = Math.max(1, Number(params.get('pagina')) || 1)
  const [exporting, setExporting] = useState(false)

  const { data, error } = useLoad<Page<SaleRow>>(
    JSON.stringify([month, status, method, sort, page]),
    () => listSales({ month, page, status, method: method || undefined, sort }),
    'Não foi possível carregar as vendas.',
  )

  async function download() {
    setExporting(true)
    try {
      const all = await listSales({ month, page: 1, status, method: method || undefined, sort: 'oldest', all: true })
      downloadCsv(month, status, all.items)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível gerar a planilha.')
    } finally {
      setExporting(false)
    }
  }

  const sold = status === 'sold'
  return (
    <section className="card reveal fin-sales" id="vendas" style={stagger(12)}>
      <div className="card-head">
        <div>
          <h2>Vendas de {monthLabel(month)}</h2>
          <p>{data ? `${intFmt.format(data.total)} ${data.total === 1 ? 'pedido' : 'pedidos'} · clique para abrir` : 'Carregando…'}</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={download} disabled={exporting || !data?.total}>
          <Icon name="download" size={16} strokeWidth={2} /> {exporting ? 'Gerando…' : 'Baixar planilha'}
        </button>
      </div>
      <div className="list-tools fin-tools">
        <Segmented scroll label="Situação" options={statusTabs} value={status} onChange={(v) => update({ vendas: v === 'sold' ? '' : v, pagina: '' })} />
        <Segmented label="Pagamento" options={methodTabs} value={method} onChange={(v) => update({ pagamento: v, pagina: '' })} />
        <Segmented scroll label="Ordem" options={sortTabs} value={sort} onChange={(v) => update({ ordem: v === 'recent' ? '' : v, pagina: '' })} />
      </div>

      {error ? (
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {error}
        </div>
      ) : !data ? (
        <Loading />
      ) : data.items.length === 0 ? (
        <div className="empty">
          <span className="empty-icon">
            <Icon name="money" size={26} />
          </span>
          <h2>Nada por aqui</h2>
          <p>{sold ? `Nenhuma venda em ${monthLabel(month)} com esse filtro.` : 'Nenhum pedido nessa situação no mês.'}</p>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table fin-table">
              <thead>
                <tr>
                  <th>Pedido</th>
                  <th>Cliente</th>
                  <th>Pagamento</th>
                  <th>Status</th>
                  <th className="right">Bruto</th>
                  <th className="right">Descontos</th>
                  <th className="right">Comissões</th>
                  <th className="right">Líquido</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((o, i) => {
                  const fees = o.platformFeeCents + o.partnerCommissionCents
                  return (
                    <tr key={o.id} className="clickable" style={stagger(i)} onClick={() => navigate(`/pedidos/${o.id}`, { viewTransition: true })}>
                      <td data-label="Pedido">
                        <span className="cell-person">
                          <Link viewTransition to={`/pedidos/${o.id}`} onClick={(e) => e.stopPropagation()}>
                            <strong className="num">#{o.number}</strong>
                          </Link>
                          <small className="num">{dayTime.format(new Date(o.placedAt))}</small>
                        </span>
                      </td>
                      <td data-label="Cliente">
                        <span className="cell-person">
                          <span>{o.customer}</span>
                          <small>
                            {o.items} {o.items === 1 ? 'item' : 'itens'}
                            {o.couponCode ? ` · ${o.couponCode}` : ''}
                          </small>
                        </span>
                      </td>
                      <td data-label="Pagamento">{paymentLabel(o)}</td>
                      <td data-label="Status">
                        <span className={orderStatusChip[o.status]}>{orderStatusLabel[o.status]}</span>
                      </td>
                      <td data-label="Bruto" className="right num">
                        {formatBRL(o.totalCents)}
                      </td>
                      <td data-label="Descontos" className="right num muted">
                        {o.discountCents ? `− ${formatBRL(o.discountCents)}` : '—'}
                      </td>
                      <td
                        data-label="Comissões"
                        className="right num muted"
                        title={o.partnerCommissionCents ? `Opta ${formatBRL(o.platformFeeCents)} · parceiro ${formatBRL(o.partnerCommissionCents)}` : `Opta ${formatBRL(o.platformFeeCents)}`}
                      >
                        − {formatBRL(fees)}
                      </td>
                      <td data-label="Líquido" className="right num" style={{ fontWeight: 650 }}>
                        {sold ? formatBRL(o.netCents) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={data.total} limit={data.limit} update={update} />
        </>
      )}
    </section>
  )
}

function downloadCsv(month: string, status: SalesStatus, rows: SaleRow[]) {
  const money = (c: number) => (c / 100).toFixed(2).replace('.', ',')
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`
  const lines = [
    ['Pedido', 'Data', 'Pago em', 'Cliente', 'Status', 'Pagamento', 'Parcelas', 'Itens', 'Produtos', 'Desconto', 'Frete', 'Total', 'Comissão Opta', 'Comissão parceiro', 'Líquido', 'Cupom'],
  ]
  for (const o of rows) {
    lines.push([
      `#${o.number}`,
      new Date(o.placedAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
      o.paidAt ? new Date(o.paidAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '',
      o.customer,
      orderStatusLabel[o.status],
      o.method === 'pix' ? 'Pix' : 'Cartão',
      String(o.installments),
      String(o.items),
      money(o.subtotalCents),
      money(o.discountCents),
      money(o.shippingCents),
      money(o.totalCents),
      money(o.platformFeeCents),
      money(o.partnerCommissionCents),
      status === 'sold' ? money(o.netCents) : '0,00',
      o.couponCode,
    ])
  }
  const csv = '﻿' + lines.map((r) => r.map(q).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  const suffix = status === 'sold' ? 'vendas' : status === 'pending' ? 'aguardando' : 'canceladas'
  a.download = `financeiro-${month}-${suffix}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
