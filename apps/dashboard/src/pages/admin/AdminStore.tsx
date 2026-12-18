import { formatBRL, storeHost } from '@opta/shared'
import { type FormEvent, useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import { BarChart } from '../../components/BarChart.tsx'
import { Icon, type IconName } from '../../components/Icon.tsx'
import { ApiError } from '../../lib/api.ts'
import {
  type AdminStoreDetail,
  asaasItemLabel,
  type AsaasStatus,
  asaasStatusLabel,
  getStoreDetail,
  paymentsChip,
  paymentsLabel,
  reactivateStore,
  suspendStore,
} from '../../lib/admin.ts'
import { initials, roleShort, storeUrl } from '../../lib/auth.ts'
import { stagger } from '../../lib/motion.ts'
import { dateLabel, formatPhone, orderStatusChip, orderStatusLabel, paymentLabel, whenLabel } from '../../lib/orders.ts'
import { maskDocument } from '../../lib/settings.ts'
import { toast } from '../../lib/toast.ts'
import { useLoad } from '../../lib/useLoad.ts'
import { useSheet } from '../../lib/useSheet.ts'

const monthFmt = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })
const monthLong = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const monthDate = (m: string) => new Date(`${m}-01T00:00:00Z`)

const TEMPLATE_LABEL: Record<string, string> = {
  editorial: 'Editorial',
  impacto: 'Impacto',
  vitrine: 'Vitrine',
  atelier: 'Atelier',
  mercado: 'Mercado',
}

/** Ficha de uma loja parceira, como a Opta vê: números, configuração, pagamentos, equipe e suspensão. */
export function AdminStore() {
  const { id = '' } = useParams()
  const [override, setOverride] = useState<AdminStoreDetail | null>(null)
  const [sheet, setSheet] = useState<'suspend' | 'reactivate' | null>(null)
  const [now] = useState(() => new Date())
  const loaded = useLoad<AdminStoreDetail>(id, () => getStoreDetail(id), 'Não foi possível carregar a loja.')
  const d = override?.store.id === id ? override : loaded.data

  if (loaded.error) {
    return (
      <section className="card empty reveal">
        <span className="empty-icon">
          <Icon name="alert" size={26} />
        </span>
        <h2>Loja não encontrada</h2>
        <p>{loaded.error}</p>
        <Link viewTransition to="/admin/lojas" className="btn btn-ghost btn-sm">
          Voltar às lojas
        </Link>
      </section>
    )
  }
  if (!d) {
    return (
      <div className="loading-block">
        <span className="spinner" aria-label="Carregando" />
      </div>
    )
  }

  const s = d.store
  const m = d.metrics
  const suspended = s.status === 'suspended'
  const stats: { icon: IconName; label: string; value: string; note: string }[] = [
    { icon: 'bag', label: 'Vendas (30 dias)', value: formatBRL(m.gmv30Cents), note: `${formatBRL(m.gmvCents)} desde o início` },
    { icon: 'money', label: 'Comissão da Opta (30 dias)', value: formatBRL(m.fee30Cents), note: `${formatBRL(m.feeCents)} desde o início` },
    {
      icon: 'truck',
      label: 'Pedidos pagos (30 dias)',
      value: String(m.orders30),
      note: m.toShip ? `${m.toShip} esperando envio` : m.lastOrderAt ? `último ${whenLabel(m.lastOrderAt, now)}` : 'nenhum pedido ainda',
    },
    { icon: 'users', label: 'Clientes', value: String(m.customers), note: `${m.accounts} com conta, ${m.products} produtos à venda` },
  ]

  // A resposta de suspender/reativar já é a ficha atualizada.
  const onDone = (next: AdminStoreDetail) => setOverride(next)

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <Link viewTransition to="/admin/lojas" className="link" style={{ fontSize: 14 }}>
            ← Lojas parceiras
          </Link>
          <h1 className="admin-store-title">
            {s.name}
            {suspended ? <span className="chip chip-outline chip-alert">Suspensa</span> : <span className="chip chip-soft">No ar</span>}
          </h1>
          <p>
            {storeHost(s.slug)} · na Opta desde {dateLabel(s.createdAt)}
          </p>
        </div>
        <div className="page-head-actions">
          <Link viewTransition to={`/admin/relatorios?loja=${s.id}`} className="btn btn-ghost">
            <Icon name="download" size={16} strokeWidth={2} /> Relatórios
          </Link>
          {!suspended && (
            <a className="btn btn-ghost" href={storeUrl(s.slug)} target="_blank" rel="noreferrer">
              Abrir loja <Icon name="arrow" size={16} strokeWidth={2} className="i-arrow" />
            </a>
          )}
          {suspended ? (
            <button type="button" className="btn btn-primary" onClick={() => setSheet('reactivate')}>
              Reativar loja
            </button>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={() => setSheet('suspend')}>
              Suspender loja
            </button>
          )}
        </div>
      </div>

      {suspended && s.suspension && (
        <div className="form-alert admin-suspended reveal" role="status" style={stagger(1)}>
          <Icon name="lock" size={18} />
          <div>
            <strong>Fora do ar desde {s.suspension.at ? dateLabel(s.suspension.at) : '—'}</strong>
            <p>
              {s.suspension.reason} {s.suspension.by && <span className="muted">Suspensa por {s.suspension.by}.</span>}
            </p>
            <p className="muted">A loja virtual e o checkout respondem "loja não encontrada". A equipe da loja ainda entra no painel e vê o aviso.</p>
          </div>
        </div>
      )}

      <div className="grid grid-kpi" style={{ marginBottom: 18 }}>
        {stats.map((st, i) => (
          <div key={st.label} className="card kpi reveal" style={stagger(i + 2)}>
            <span className="kpi-icon">
              <Icon name={st.icon} />
            </span>
            <div className="kpi-body">
              <span className="kpi-label">{st.label}</span>
              <div className="kpi-value">
                <strong className="num">{st.value}</strong>
              </div>
              <span className="kpi-note">{st.note}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="edit-grid">
        <div>
          <section className="card reveal" style={stagger(6)}>
            <div className="card-head">
              <div>
                <h2>Vendas por mês</h2>
                <p>Pedidos pagos nos últimos 12 meses</p>
              </div>
            </div>
            <BarChart
              label="Vendas da loja por mês"
              points={d.months.map((mo) => ({
                key: mo.month,
                value: mo.cents,
                tip: formatBRL(mo.cents),
                sub: `${monthLong.format(monthDate(mo.month))}, ${mo.orders} ${mo.orders === 1 ? 'pedido' : 'pedidos'}, ${formatBRL(mo.feeCents)} de comissão`,
              }))}
              xLabels={[0, 3, 6, 9, 11].map((i) => monthFmt.format(monthDate(d.months[i]!.month)).replace('.', ''))}
              yFormat={(v) => compact.format(v / 100)}
            />
          </section>

          <section className="card reveal" style={stagger(7)}>
            <div className="card-head">
              <h2>Últimos pedidos</h2>
              <span className="muted" style={{ fontSize: 13 }}>
                Comissão de 2% sobre o total
              </span>
            </div>
            {d.recentOrders.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                Nenhum pedido ainda.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Pedido</th>
                      <th>Cliente</th>
                      <th>Pagamento</th>
                      <th>Status</th>
                      <th className="right">Total</th>
                      <th className="right">Comissão</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.recentOrders.map((o, i) => (
                      <tr key={o.id} style={stagger(i)}>
                        <td>
                          <span className="cell-person">
                            <strong className="num">#{o.number}</strong>
                            <small>{whenLabel(o.placedAt, now)}</small>
                          </span>
                        </td>
                        <td>
                          <span className="cell-person clip">
                            <span>{o.customerName}</span>
                          </span>
                        </td>
                        <td>{paymentLabel(o.payment)}</td>
                        <td>
                          <span className={orderStatusChip[o.status]}>{orderStatusLabel[o.status]}</span>
                        </td>
                        <td className="right num" style={{ fontWeight: 650 }}>
                          {formatBRL(o.totalCents)}
                        </td>
                        <td className="right num muted">{formatBRL(o.platformFeeCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div>
          <SetupCard d={d} />
          <PaymentsCard d={d} now={now} />
          <ProfileCard d={d} />
          <TeamCard d={d} now={now} />
        </div>
      </div>

      {sheet === 'suspend' && <SuspendSheet store={d} onClose={() => setSheet(null)} onDone={onDone} />}
      {sheet === 'reactivate' && <ReactivateSheet store={d} onClose={() => setSheet(null)} onDone={onDone} />}
    </>
  )
}

function SetupCard({ d }: { d: AdminStoreDetail }) {
  const done = d.setup.filter((x) => x.done).length
  return (
    <section className="card reveal" style={stagger(8)}>
      <div className="card-head" style={{ alignItems: 'center' }}>
        <h2>Configuração</h2>
        <span className="num muted">
          {done} de {d.setup.length}
        </span>
      </div>
      <ul className="admin-checklist">
        {d.setup.map((st) => (
          <li key={st.key} data-done={st.done || undefined}>
            <span className="admin-check" aria-hidden="true">
              {st.done && <Icon name="check" size={12} strokeWidth={3} />}
            </span>
            <span>
              {st.label}
              {st.key === 'profile' && !st.done && d.profileMissing.length > 0 && <small>Falta {d.profileMissing.join(', ')}</small>}
              {st.key === 'appearance' && st.done && d.store.template && <small>Modelo {TEMPLATE_LABEL[d.store.template] ?? d.store.template}</small>}
            </span>
            <span className="sr-only">{st.done ? 'feito' : 'falta'}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function PaymentsCard({ d, now }: { d: AdminStoreDetail; now: Date }) {
  const p = d.payments
  const items = Object.keys(asaasItemLabel) as (keyof AsaasStatus)[]
  return (
    <section className="card reveal" style={stagger(9)}>
      <div className="card-head" style={{ alignItems: 'center' }}>
        <h2>Pagamentos (Asaas)</h2>
        <span className={paymentsChip[p.state]}>{paymentsLabel[p.state]}</span>
      </div>
      {p.state === 'none' ? (
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          A loja ainda não abriu a conta de recebimento. Sem ela, não vende pelo site.
        </p>
      ) : (
        <>
          <dl className="admin-kv">
            {items.map((k) => (
              <div key={k}>
                <dt>{asaasItemLabel[k]}</dt>
                <dd data-state={p.status?.[k] ?? 'PENDING'}>{asaasStatusLabel(p.status?.[k])}</dd>
              </div>
            ))}
          </dl>
          <ul className="facts">
            {p.activatedAt && (
              <li>
                <Icon name="card" size={16} />
                <span>Conta aberta em {dateLabel(p.activatedAt)}</span>
              </li>
            )}
            {p.checkedAt && (
              <li>
                <Icon name="history" size={16} />
                <span>Consultada no Asaas {whenLabel(p.checkedAt, now)}</span>
              </li>
            )}
            {p.accountId && (
              <li>
                <Icon name="ticket" size={16} />
                <span>
                  Conta <code className="num">{p.accountId}</code>
                </span>
              </li>
            )}
          </ul>
        </>
      )}
    </section>
  )
}

function ProfileCard({ d }: { d: AdminStoreDetail }) {
  const s = d.store
  const a = s.address
  return (
    <section className="card reveal" style={stagger(10)}>
      <div className="card-head">
        <h2>Dados da loja</h2>
      </div>
      <ul className="facts">
        <li>
          <Icon name="store" size={16} />
          <span>
            {s.legalName || <span className="muted">Sem razão social</span>}
            {s.document && (
              <small className="admin-fact-sub">
                {s.documentType === 'cpf' ? 'CPF' : 'CNPJ'} {maskDocument(s.document)}
              </small>
            )}
          </span>
        </li>
        <li>
          <Icon name="mail" size={16} />
          {s.email ? (
            <a className="link" href={`mailto:${s.email}`}>
              {s.email}
            </a>
          ) : (
            <span className="muted">Sem e-mail de contato</span>
          )}
        </li>
        {(s.whatsapp || s.phone) && (
          <li>
            <Icon name="phone" size={16} />
            <span>
              {s.whatsapp && <>WhatsApp {formatPhone(s.whatsapp)}</>}
              {s.whatsapp && s.phone && <br />}
              {s.phone && <>Telefone {formatPhone(s.phone)}</>}
            </span>
          </li>
        )}
        <li>
          <Icon name="pin" size={16} />
          {a ? (
            <span>
              {a.street}, {a.number}
              {a.complement ? ` - ${a.complement}` : ''}
              <small className="admin-fact-sub">
                {a.district}, {a.city} - {a.state}, CEP {a.zip.replace(/^(\d{5})(\d{3})$/, '$1-$2')}
              </small>
            </span>
          ) : (
            <span className="muted">Sem endereço de envio</span>
          )}
        </li>
        {s.previousSlugs.length > 0 && (
          <li>
            <Icon name="history" size={16} />
            <span>
              Endereços antigos
              <small className="admin-fact-sub">{s.previousSlugs.join(', ')}</small>
            </span>
          </li>
        )}
      </ul>
    </section>
  )
}

function TeamCard({ d, now }: { d: AdminStoreDetail; now: Date }) {
  return (
    <section className="card reveal" style={stagger(11)}>
      <div className="card-head" style={{ alignItems: 'center' }}>
        <h2>Equipe</h2>
        <span className="num muted">{d.team.length}</span>
      </div>
      <ul className="admin-team">
        {d.team.map((p) => (
          <li key={p.userId}>
            <span className="avatar">{initials(p.name)}</span>
            <span>
              <strong>{p.name}</strong>
              <small>
                <a className="link" href={`mailto:${p.email}`}>
                  {p.email}
                </a>
              </small>
            </span>
            <span className="admin-team-meta">
              <span className="chip chip-soft">{roleShort[p.role]}</span>
              <small className="muted">desde {whenLabel(p.since, now)}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function SuspendSheet({
  store,
  onClose,
  onDone,
}: {
  store: AdminStoreDetail
  onClose: () => void
  onDone: (d: AdminStoreDetail) => void
}) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (reason.trim().length < 5) {
      setError('Escreva o motivo: ele aparece para a equipe da loja.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const next = await suspendStore(store.store.id, reason.trim())
      onDone(next)
      toast(`${store.store.name} suspensa. A loja saiu do ar.`)
      sheet.close()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível suspender agora.')
      setBusy(false)
    }
  }

  return (
    <dialog ref={sheet.ref} className="sheet" aria-labelledby={`${id}-title`} {...sheet.props}>
      <form method="dialog" className="sheet-close">
        <button type="submit" className="icon-btn" aria-label="Fechar">
          ×
        </button>
      </form>
      <header className="sheet-head">
        <span className="kpi-label">Suspender loja</span>
        <h2 id={`${id}-title`}>{store.store.name}</h2>
        <p className="muted">{storeHost(store.store.slug)}</p>
      </header>
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        <ul className="facts">
          <li>
            <Icon name="lock" size={16} />
            <span>A loja virtual e o checkout saem do ar na hora: quem acessar vê "loja não encontrada".</span>
          </li>
          <li>
            <Icon name="users" size={16} />
            <span>A equipe da loja continua entrando no painel e vê um aviso com o motivo.</span>
          </li>
          <li>
            <Icon name="history" size={16} />
            <span>Produtos, pedidos e clientes continuam guardados. Dá para reativar depois.</span>
          </li>
        </ul>
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}
        <div className="field">
          <label htmlFor={`${id}-reason`}>Motivo</label>
          <textarea
            id={`${id}-reason`}
            className="textarea"
            style={{ minHeight: 100 }}
            maxLength={300}
            value={reason}
            placeholder="Ex.: documentação pendente no Asaas, pedido da própria loja…"
            onChange={(e) => setReason(e.target.value)}
          />
          <span className="field-hint">Aparece para a equipe da loja, no aviso do painel.</span>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => sheet.close()}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
            {busy ? 'Suspendendo…' : 'Suspender loja'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

function ReactivateSheet({
  store,
  onClose,
  onDone,
}: {
  store: AdminStoreDetail
  onClose: () => void
  onDone: (d: AdminStoreDetail) => void
}) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onConfirm() {
    setBusy(true)
    setError('')
    try {
      const next = await reactivateStore(store.store.id)
      onDone(next)
      toast(`${store.store.name} reativada. A loja voltou ao ar.`)
      sheet.close()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível reativar agora.')
      setBusy(false)
    }
  }

  return (
    <dialog ref={sheet.ref} className="sheet" aria-labelledby={`${id}-title`} {...sheet.props}>
      <form method="dialog" className="sheet-close">
        <button type="submit" className="icon-btn" aria-label="Fechar">
          ×
        </button>
      </form>
      <header className="sheet-head">
        <span className="kpi-label">Reativar loja</span>
        <h2 id={`${id}-title`}>{store.store.name}</h2>
        <p className="muted">{storeHost(store.store.slug)}</p>
      </header>
      <div className="form-stack">
        {store.store.suspension?.reason && (
          <ul className="facts">
            <li>
              <Icon name="lock" size={16} />
              <span>
                Suspensa por: {store.store.suspension.reason}
                {store.store.suspension.at && <small className="admin-fact-sub">em {dateLabel(store.store.suspension.at)}</small>}
              </span>
            </li>
          </ul>
        )}
        <p style={{ margin: 0 }}>A loja virtual e o checkout voltam ao ar na hora, e o aviso some do painel da loja.</p>
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => sheet.close()}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void onConfirm()}>
            {busy ? 'Reativando…' : 'Reativar loja'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
