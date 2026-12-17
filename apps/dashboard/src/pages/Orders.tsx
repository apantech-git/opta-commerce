import { formatBRL } from '@opta/shared'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Pager } from '../components/Pager.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { ApiError } from '../lib/api.ts'
import type { Page } from '../lib/catalog.ts'
import { stagger } from '../lib/motion.ts'
import {
  changeOrderStatus,
  listOrders,
  type OrderFilter,
  type OrderRow,
  type OrderStatus,
  orderStatusChip,
  orderStatusLabel,
  paymentLabel,
  useOrderSummary,
  whenLabel,
} from '../lib/orders.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'

const intFmt = new Intl.NumberFormat('pt-BR')

export function Orders() {
  const [params, setParams] = useSearchParams()
  const view = params.get('vista') === 'historico' ? 'historico' : 'quadro'
  const summary = useOrderSummary()

  function update(next: Record<string, string>) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true })
  }

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Pedidos</h1>
          <p>
            {summary
              ? `${intFmt.format(summary.total)} ${summary.total === 1 ? 'pedido' : 'pedidos'}${
                  summary.toShip ? ` · ${summary.toShip} para enviar` : ''
                }${summary.pending ? ` · ${summary.pending} aguardando pagamento` : ''}`
              : 'Carregando…'}
          </p>
        </div>
        <div className="page-head-actions">
          <Segmented
            role="tablist"
            label="Visão dos pedidos"
            options={[
              { value: 'quadro', label: 'Quadro' },
              { value: 'historico', label: 'Histórico' },
            ]}
            value={view}
            onChange={(v) => setParams(v === 'quadro' ? {} : { vista: 'historico' }, { replace: true, viewTransition: true })}
          />
        </div>
      </div>

      {view === 'quadro' ? <Board /> : <History params={params} update={update} />}
    </>
  )
}

// ---------- Quadro: o pedido anda da esquerda para a direita ----------

type Step = 'preparing' | 'shipped' | 'delivered'
type Column = { status: OrderStatus; title: string; hint: string; action?: { label: string; to: Step } }

const columns: Column[] = [
  { status: 'pending', title: 'Aguardando pagamento', hint: 'Itens reservados até o pagamento confirmar.' },
  { status: 'paid', title: 'Pagos', hint: 'Nada para separar agora.', action: { label: 'Separar', to: 'preparing' } },
  { status: 'preparing', title: 'Em separação', hint: 'Nada sendo embalado.', action: { label: 'Enviar', to: 'shipped' } },
  { status: 'shipped', title: 'Enviados', hint: 'Nada a caminho.', action: { label: 'Entregue', to: 'delivered' } },
]

type BoardData = Record<OrderStatus, OrderRow[]>

async function loadBoard(): Promise<BoardData> {
  const pages = await Promise.all(columns.map((c) => listOrders({ page: 1, status: c.status, limit: 50 })))
  const data: BoardData = { pending: [], paid: [], preparing: [], shipped: [], delivered: [], canceled: [] }
  columns.forEach((c, i) => {
    data[c.status] = pages[i]!.items
  })
  return data
}

/** Atualiza o quadro dentro de uma transição de visualização: o cartão voa até a coluna nova. */
function morph(apply: () => void) {
  const root = document.documentElement
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply()
  root.dataset.vt = 'board'
  const t = document.startViewTransition(() => flushSync(apply))
  void t.finished.finally(() => delete root.dataset.vt)
}

function Board() {
  const navigate = useNavigate()
  const [now] = useState(() => new Date())
  const { data, error, set } = useLoad<BoardData>('board', loadBoard, 'Não foi possível carregar os pedidos.')
  const [busy, setBusy] = useState<string | null>(null)

  async function advance(o: OrderRow, to: 'preparing' | 'delivered') {
    if (!data) return
    setBusy(o.id)
    try {
      await changeOrderStatus(o.id, { status: to })
      morph(() =>
        set({
          ...data,
          [o.status]: data[o.status].filter((x) => x.id !== o.id),
          [to]: [{ ...o, status: to }, ...data[to]],
        }),
      )
      toast(to === 'preparing' ? `Pedido #${o.number} em separação` : `Pedido #${o.number} entregue`)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível mudar o status agora.')
    } finally {
      setBusy(null)
    }
  }

  function act(o: OrderRow, to: Step) {
    // Enviar pede o código de rastreio: abre o pedido já com o painel de envio.
    if (to === 'shipped') navigate(`/pedidos/${o.id}?enviar=1`, { viewTransition: true })
    else void advance(o, to)
  }

  if (error) {
    return (
      <div className="form-alert" role="alert">
        <Icon name="alert" size={18} />
        {error}
      </div>
    )
  }

  return (
    <div className="board">
      {columns.map((col, ci) => {
        const items = data?.[col.status] ?? []
        const sum = items.reduce((s, o) => s + o.totalCents, 0)
        return (
          <section key={col.status} className="board-col reveal" style={stagger(ci + 1)} data-status={col.status} aria-label={col.title}>
            <header className="board-head">
              <h2>{col.title}</h2>
              <span className="board-count num">{data ? items.length : '·'}</span>
              <p>{items.length ? formatBRL(sum) : data ? col.hint : 'Carregando…'}</p>
            </header>
            <div className="board-list">
              {items.map((o, i) => (
                <article
                  key={o.id}
                  className="order-card"
                  style={stagger(i, { '--vtn': `oc-${o.id}` })}
                  data-busy={busy === o.id || undefined}
                >
                  <Link viewTransition to={`/pedidos/${o.id}`} className="order-card-link" aria-label={`Pedido #${o.number}, ${o.customer.name}`} />
                  <div className="order-card-top">
                    <strong className="num">#{o.number}</strong>
                    <small>{whenLabel(o.placedAt, now)}</small>
                  </div>
                  <span className="order-card-name">{o.customer.name}</span>
                  <small className="muted">{o.city}</small>
                  <div className="order-card-items">
                    <span className="thumbs">
                      {o.thumbs.map((t, k) =>
                        t ? (
                          <img key={k} src={t} alt="" loading="lazy" />
                        ) : (
                          <span key={k} className="no-img">
                            <Icon name="tag" size={12} />
                          </span>
                        ),
                      )}
                      {o.itemsCount > o.thumbs.length && <span className="thumbs-more num">+{o.itemsCount - o.thumbs.length}</span>}
                    </span>
                    <strong className="num">{formatBRL(o.totalCents)}</strong>
                  </div>
                  <div className="order-card-foot">
                    <span className="muted">{paymentLabel(o.payment)}</span>
                    {col.action && (
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busy === o.id} onClick={() => act(o, col.action!.to)}>
                        {col.action.label} <Icon name="arrowRight" size={14} strokeWidth={2.2} />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

// ---------- Histórico: tabela com tudo, para buscar ----------

const tabs: { value: OrderFilter | ''; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'delivered', label: 'Entregues' },
  { value: 'canceled', label: 'Cancelados' },
]

function History({ params, update }: { params: URLSearchParams; update: (n: Record<string, string>) => void }) {
  const navigate = useNavigate()
  const search = params.get('busca') ?? ''
  const raw = params.get('status') ?? ''
  const status = (tabs.some((t) => t.value === raw) ? raw : '') as OrderFilter | ''
  const page = Math.max(1, Number(params.get('pagina')) || 1)
  const [typed, setTyped] = useState(search)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [now] = useState(() => new Date())

  const { data, error } = useLoad<Page<OrderRow>>(
    JSON.stringify([page, search, status]),
    () => listOrders({ page, search: search || undefined, status: status || undefined }),
    'Não foi possível carregar os pedidos.',
  )

  function onType(value: string) {
    setTyped(value)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => update({ busca: value.trim(), pagina: '' }), 300)
  }

  return (
    <section className="card reveal" style={stagger(1)}>
      <div className="list-tools">
        <label className="search">
          <Icon name="search" size={17} strokeWidth={2} />
          <span className="sr-only">Buscar pedidos</span>
          <input type="search" placeholder="Número, nome ou e-mail" value={typed} onChange={(e) => onType(e.target.value)} />
        </label>
        <Segmented scroll label="Filtrar histórico" options={tabs} value={status} onChange={(v) => update({ status: v, pagina: '' })} />
      </div>

      {error ? (
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {error}
        </div>
      ) : !data ? (
        <div className="loading-block">
          <span className="spinner" aria-label="Carregando" />
        </div>
      ) : data.items.length === 0 ? (
        <div className="empty">
          <span className="empty-icon">
            <Icon name="bag" size={26} />
          </span>
          <h2>{search ? 'Nada encontrado' : 'Nenhum pedido aqui'}</h2>
          <p>{search ? 'Busque pelo número do pedido, nome ou e-mail.' : 'Os pedidos da loja aparecem aqui assim que alguém comprar.'}</p>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Pedido</th>
                  <th>Cliente</th>
                  <th>Itens</th>
                  <th>Pagamento</th>
                  <th>Status</th>
                  <th className="right">Total</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((o, i) => (
                  <tr key={o.id} className="clickable" style={stagger(i)} onClick={() => navigate(`/pedidos/${o.id}`, { viewTransition: true })}>
                    <td>
                      <span className="cell-person">
                        <Link viewTransition to={`/pedidos/${o.id}`} onClick={(e) => e.stopPropagation()}>
                          <strong className="num">#{o.number}</strong>
                        </Link>
                        <small>{whenLabel(o.placedAt, now)}</small>
                      </span>
                    </td>
                    <td>
                      <span className="cell-person">
                        <span>{o.customer.name}</span>
                        <small>{o.city}</small>
                      </span>
                    </td>
                    <td>
                      <span className="cell-person clip">
                        <span>
                          {o.itemsCount} {o.itemsCount === 1 ? 'item' : 'itens'}
                        </span>
                        <small>{o.firstItem}</small>
                      </span>
                    </td>
                    <td>{paymentLabel(o.payment)}</td>
                    <td>
                      <span className={orderStatusChip[o.status]}>{orderStatusLabel[o.status]}</span>
                    </td>
                    <td className="right num" style={{ fontWeight: 650 }}>
                      {formatBRL(o.totalCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={data.total} limit={data.limit} update={update} />
        </>
      )}
    </section>
  )
}
