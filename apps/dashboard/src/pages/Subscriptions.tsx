import { formatBRL } from '@opta/shared'
import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Pager } from '../components/Pager.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { Stat } from '../components/Stat.tsx'
import type { Page } from '../lib/catalog.ts'
import { stagger } from '../lib/motion.ts'
import {
  dayLabel,
  listSubscriptions,
  subscriptionStatusChip,
  subscriptionStatusLabel,
  subscriptionSummary,
  type SubscriptionRow,
  type SubscriptionStatus,
} from '../lib/subscriptions.ts'
import { useLoad } from '../lib/useLoad.ts'

type Filter = SubscriptionStatus | 'all'

const filters: { value: Filter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'active', label: 'Ativas' },
  { value: 'past_due', label: 'Cobrança recusada' },
  { value: 'canceled', label: 'Canceladas' },
]

/** Assinaturas mensais: quem assina, quanto entra por mês e o que precisa de atenção. */
export function Subscriptions() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const search = params.get('busca') ?? ''
  const raw = params.get('status') as Filter | null
  const status = filters.some((f) => f.value === raw) ? raw! : 'all'
  const page = Math.max(1, Number(params.get('pagina')) || 1)
  const [typed, setTyped] = useState(search)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const summary = useLoad('summary', subscriptionSummary, '')
  const { data, error } = useLoad<Page<SubscriptionRow>>(
    JSON.stringify([page, search, status]),
    () => listSubscriptions({ page, search: search || undefined, status: status === 'all' ? undefined : status }),
    'Não foi possível carregar as assinaturas.',
  )

  function update(next: Record<string, string>) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true })
  }

  function onType(value: string) {
    setTyped(value)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => update({ busca: value.trim(), pagina: '' }), 300)
  }

  const s = summary.data
  const filtered = !!search || status !== 'all'

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Assinaturas</h1>
          <p>Produtos vendidos por mês: o cartão é cobrado automaticamente e cada mês pago vira um pedido para enviar.</p>
        </div>
      </div>

      <div className="grid grid-kpi stat-row">
        <Stat i={1} icon="repeat" label="Ativas" value={s?.active ?? null} note="cobrando todo mês" onClick={() => update({ status: 'active', pagina: '' })} active={status === 'active'} />
        <Stat i={2} icon="money" label="Receita mensal" value={s?.monthlyCents ?? null} format={(v) => formatBRL(Math.round(v))} note="produto + frete, antes das taxas" />
        <Stat
          i={3}
          icon="alert"
          label="Cobrança recusada"
          value={s?.pastDue ?? null}
          note="o Asaas tenta de novo"
          onClick={() => update({ status: 'past_due', pagina: '' })}
          active={status === 'past_due'}
        />
        <Stat i={4} icon="x" label="Canceladas" value={s?.canceled ?? null} note="no total" onClick={() => update({ status: 'canceled', pagina: '' })} active={status === 'canceled'} />
      </div>

      <div className="list-tools toolbar reveal" style={stagger(5)}>
        <label className="search">
          <Icon name="search" size={17} strokeWidth={2} />
          <span className="sr-only">Buscar assinaturas</span>
          <input type="search" placeholder="Cliente, e-mail ou produto" value={typed} onChange={(e) => onType(e.target.value)} />
        </label>
        <Segmented scroll label="Filtrar por situação" options={filters} value={status} onChange={(v) => update({ status: v === 'all' ? '' : v, pagina: '' })} />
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
        <section className="card empty reveal">
          <span className="empty-icon">
            <Icon name="repeat" size={26} />
          </span>
          <h2>{filtered ? 'Nada encontrado' : 'Nenhuma assinatura ainda'}</h2>
          <p>
            {search
              ? 'Busque pelo nome ou e-mail do cliente, ou pelo produto.'
              : filtered
                ? 'Nenhuma assinatura nesta situação.'
                : 'Para vender por assinatura, abra um produto e escolha "Assinatura mensal" em Forma de venda.'}
          </p>
          {!filtered && (
            <Link viewTransition to="/produtos" className="btn btn-ghost btn-sm">
              Ver produtos
            </Link>
          )}
        </section>
      ) : (
        <section className="card reveal" style={stagger(6)}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Produto</th>
                  <th className="right">Mensalidade</th>
                  <th className="right">Meses pagos</th>
                  <th>Próxima cobrança</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r, i) => (
                  <tr key={r.id} className="clickable" style={stagger(i)} onClick={() => navigate(`/assinaturas/${r.id}`, { viewTransition: true })}>
                    <td>
                      <span className="cell-person clip">
                        <Link viewTransition to={`/assinaturas/${r.id}`} onClick={(e) => e.stopPropagation()}>
                          <strong>{r.customer.name}</strong>
                        </Link>
                        <small>{r.customer.email}</small>
                      </span>
                    </td>
                    <td data-label="Produto">
                      <span className="cell-product">
                        {r.product.image ? (
                          <img src={r.product.image} alt="" loading="lazy" />
                        ) : (
                          <span className="no-img">
                            <Icon name="tag" size={18} />
                          </span>
                        )}
                        <span>
                          <strong>{r.product.name}</strong>
                          <small>{r.product.variantLabel || r.city}</small>
                        </span>
                      </span>
                    </td>
                    <td className="right num" data-label="Mensalidade">
                      {formatBRL(r.totalCents)}
                    </td>
                    <td className="right num" data-label="Meses pagos">
                      {r.cyclesPaid}
                    </td>
                    <td className="num" data-label="Próxima cobrança">
                      {r.status === 'canceled' ? <span className="muted">Cancelada em {r.canceledAt ? new Date(r.canceledAt).toLocaleDateString('pt-BR') : '—'}</span> : dayLabel(r.nextChargeDate)}
                    </td>
                    <td data-label="Situação">
                      <span className={subscriptionStatusChip[r.status]}>{subscriptionStatusLabel[r.status]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} total={data.total} limit={data.limit} update={update} />
        </section>
      )}
    </>
  )
}
