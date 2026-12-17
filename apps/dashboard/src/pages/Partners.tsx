import { formatBRL } from '@opta/shared'
import { type FormEvent, useId, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { Stat } from '../components/Stat.tsx'
import { ApiError } from '../lib/api.ts'
import { initials, useSession } from '../lib/auth.ts'
import { couponStateChip, couponStateLabel, couponValue } from '../lib/coupons.ts'
import { centsToInput, parseBRL } from '../lib/money.ts'
import { stagger } from '../lib/motion.ts'
import { dateLabel, formatPhone, orderStatusLabel, whatsappUrl } from '../lib/orders.ts'
import {
  addPayout,
  createPartner,
  deletePartner,
  deletePayout,
  formatDocument,
  getPartner,
  getStatement,
  listPartners,
  type Partner,
  type PartnerFields,
  type PartnerKind,
  type PartnerListItem,
  type PartnerRow,
  partnerKindLabel,
  percentLabel,
  type StatementEntry,
  updatePartner,
} from '../lib/partners.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'
import { useSheet } from '../lib/useSheet.ts'

// ---------- Lista (aba "Parceiros" da tela de Cupons) ----------

/** Parceiros como cartões de conta: quanto venderam com os cupons e quanto a loja deve a cada um. */
export function PartnersView({ creating, onCreated }: { creating: boolean; onCreated: () => void }) {
  const navigate = useNavigate()
  const { data, error } = useLoad('partners', listPartners, 'Não foi possível carregar os parceiros.')
  const s = data?.summary

  return (
    <>
      <div className="grid grid-kpi stat-row">
        <Stat i={1} icon="users" label="Parceiros ativos" value={s?.active ?? null} note={data ? `${data.items.length} cadastrados` : undefined} />
        <Stat i={2} icon="bag" label="Vendas pelos parceiros" value={s?.orders ?? null} note={s ? `${formatBRL(s.revenueCents)} vendidos` : undefined} />
        <Stat i={3} icon="money" label="Comissão a pagar" value={s?.balanceCents ?? null} format={(v) => formatBRL(Math.round(v))} note="saldo somado de todos" />
        <Stat i={4} icon="check" label="Já repassado" value={s?.paidCents ?? null} format={(v) => formatBRL(Math.round(v))} note="pagamentos registrados" />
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
            <Icon name="users" size={26} />
          </span>
          <h2>Nenhum parceiro ainda</h2>
          <p>
            Cadastre lojas parceiras, influenciadores ou empresas que divulgam cupons da loja. Cada venda com o cupom deles entra no extrato, com a
            comissão.
          </p>
        </section>
      ) : (
        <ul className="partners">
          {data.items.map((p, i) => (
            <PartnerCard key={p.id} p={p} i={i} />
          ))}
        </ul>
      )}

      {creating && (
        <PartnerDialog
          partner={null}
          onClose={onCreated}
          onSaved={(p) => navigate(`/cupons/parceiros/${p.id}`, { viewTransition: true })}
        />
      )}
    </>
  )
}

function PartnerCard({ p, i }: { p: PartnerListItem; i: number }) {
  return (
    <li className="card partner-card reveal" style={stagger(i + 6)} data-inactive={!p.active || undefined}>
      <Link viewTransition to={`/cupons/parceiros/${p.id}`} className="person-card-link" aria-label={`Extrato de ${p.name}`} />
      <div className="person-card-top">
        <span className="avatar avatar-lg">{initials(p.name.replace(/^@/, ''))}</span>
        <div>
          <strong>{p.name}</strong>
          <small>
            {partnerKindLabel[p.kind]}
            {p.commissionBps ? ` · comissão de ${percentLabel(p.commissionBps)}` : ' · sem comissão'}
          </small>
        </div>
        {!p.active && <span className="chip chip-outline">Encerrada</span>}
      </div>
      <div className="partner-codes">
        {p.coupons.length ? (
          p.coupons.map((c) => (
            <span key={c} className="coupon-tag">
              {c}
            </span>
          ))
        ) : (
          <span className="muted">Nenhum cupom vinculado</span>
        )}
      </div>
      <dl className="person-card-stats">
        <div>
          <dt>Vendas</dt>
          <dd className="num">{p.stats.orders}</dd>
        </div>
        <div>
          <dt>Vendido</dt>
          <dd className="num">{formatBRL(p.stats.revenueCents)}</dd>
        </div>
        <div>
          <dt>Comissão</dt>
          <dd className="num">{formatBRL(p.stats.commissionCents)}</dd>
        </div>
      </dl>
      <div className="partner-balance" data-due={p.balanceCents > 0 || undefined}>
        <span>{p.balanceCents > 0 ? 'A pagar' : 'Em dia'}</span>
        <strong className="num">{formatBRL(p.balanceCents)}</strong>
      </div>
    </li>
  )
}

// ---------- Ficha do parceiro, com extrato ----------

const monthFmt = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
const dayFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' })

/** Extrato agrupado por mês, como num banco. */
function byMonth(entries: StatementEntry[]) {
  const groups: { label: string; items: StatementEntry[] }[] = []
  for (const e of entries) {
    const label = monthFmt.format(new Date(e.at))
    const last = groups.at(-1)
    if (last?.label === label) last.items.push(e)
    else groups.push({ label, items: [e] })
  }
  return groups
}

/** Planilha do extrato (abre no Excel em português: separador ";" e vírgula decimal). */
function downloadCsv(p: Partner, entries: StatementEntry[]) {
  const money = (c: number) => (c / 100).toFixed(2).replace('.', ',')
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`
  const rows = [['Data', 'Tipo', 'Pedido', 'Cliente', 'Cupom', 'Situação', 'Valor da venda', 'Comissão', 'Repasse', 'Saldo', 'Observação']]
  for (const e of [...entries].reverse()) {
    const date = new Date(e.at).toLocaleString('pt-BR')
    if (e.kind === 'sale') {
      rows.push([
        date,
        'Venda',
        `#${e.order.number}`,
        e.order.customer,
        e.order.couponCode,
        e.counts ? orderStatusLabel[e.order.status] : `${orderStatusLabel[e.order.status]} (não conta)`,
        money(e.order.totalCents),
        e.counts ? money(e.amountCents) : '0,00',
        '',
        money(e.balanceCents),
        '',
      ])
    } else {
      rows.push([date, 'Repasse', '', '', '', '', '', '', money(e.amountCents), money(e.balanceCents), e.note])
    }
  }
  const csv = '﻿' + rows.map((r) => r.map(q).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `extrato-${p.name.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase()}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

export function PartnerDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const session = useSession()
  const owner = session?.role === 'owner'
  const [version, setVersion] = useState(0)
  const [dialog, setDialog] = useState<'edit' | 'payout' | null>(null)
  const key = `${id}:${version}`
  const { data: p, error } = useLoad<Partner>(key, () => getPartner(id), 'Não foi possível carregar o parceiro.')
  const st = useLoad(key, () => getStatement(id), 'Não foi possível carregar o extrato.')
  const reload = () => setVersion((v) => v + 1)

  async function undoPayout(e: StatementEntry) {
    if (!confirm(`Desfazer o repasse de ${formatBRL(e.amountCents)}? O valor volta para o saldo a pagar.`)) return
    try {
      await deletePayout(id, e.id)
      toast('Repasse desfeito')
      reload()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível desfazer agora.')
    }
  }

  if (error) {
    return (
      <section className="card empty reveal">
        <span className="empty-icon">
          <Icon name="alert" size={26} />
        </span>
        <h2>Parceiro não encontrado</h2>
        <p>{error}</p>
        <Link viewTransition to="/cupons?vista=parceiros" className="btn btn-ghost btn-sm">
          Voltar aos parceiros
        </Link>
      </section>
    )
  }
  if (!p) {
    return (
      <div className="loading-block">
        <span className="spinner" aria-label="Carregando" />
      </div>
    )
  }

  const entries = st.data?.entries ?? []

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <Link viewTransition to="/cupons?vista=parceiros" className="link" style={{ fontSize: 14 }}>
            ← Parceiros
          </Link>
          <h1>{p.name}</h1>
          <p>
            {partnerKindLabel[p.kind]} · {p.commissionBps ? `comissão de ${percentLabel(p.commissionBps)} sobre os produtos` : 'sem comissão'}
            {!p.active && ' · parceria encerrada'}
          </p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setDialog('edit')}>
            Editar
          </button>
          {owner && (p.commissionBps > 0 || p.balanceCents > 0) && (
            <button type="button" className="btn btn-primary" disabled={p.balanceCents <= 0} onClick={() => setDialog('payout')}>
              <Icon name="money" size={16} /> Registrar repasse
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-kpi stat-row">
        <Stat i={1} icon="bag" label="Vendido com os cupons" value={p.stats.revenueCents} format={(v) => formatBRL(Math.round(v))} note={`${p.stats.orders} ${p.stats.orders === 1 ? 'venda paga' : 'vendas pagas'}`} />
        <Stat i={2} icon="percent" label="Comissão gerada" value={p.stats.commissionCents} format={(v) => formatBRL(Math.round(v))} note={`desconto dado: ${formatBRL(p.stats.discountCents)}`} />
        <Stat i={3} icon="check" label="Já repassado" value={p.paidCents} format={(v) => formatBRL(Math.round(v))} />
        <Stat i={4} icon="money" label="Saldo a pagar" value={p.balanceCents} format={(v) => formatBRL(Math.round(v))} note={p.balanceCents > 0 ? 'comissão ainda não paga' : 'tudo em dia'} />
      </div>

      <div className="edit-grid">
        <div>
          <section className="card reveal" style={stagger(5)}>
            <div className="card-head">
              <h2>Extrato</h2>
              {entries.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => downloadCsv(p, entries)}>
                  Baixar planilha
                </button>
              )}
            </div>
            {st.error ? (
              <p className="muted">{st.error}</p>
            ) : !st.data ? (
              <div className="loading-block">
                <span className="spinner" aria-label="Carregando" />
              </div>
            ) : entries.length === 0 ? (
              <p className="muted">Nenhuma venda com os cupons deste parceiro ainda. Vincule um cupom a ele na aba Cupons.</p>
            ) : (
              <div className="ledger">
                {byMonth(entries).map((g) => (
                  <section key={g.label}>
                    <h3 className="ledger-month">{g.label}</h3>
                    <ul>
                      {g.items.map((e) => (
                        <li key={e.kind + e.id} className="ledger-row" data-kind={e.kind} data-void={!e.counts || undefined}>
                          <span className="ledger-icon" aria-hidden="true">
                            <Icon name={e.kind === 'sale' ? 'bag' : 'arrowRight'} size={16} />
                          </span>
                          <span className="ledger-what">
                            {e.kind === 'sale' ? (
                              <>
                                <strong>
                                  <Link viewTransition to={`/pedidos/${e.order.id}`} className="link">
                                    Pedido #{e.order.number}
                                  </Link>{' '}
                                  · {e.order.customer}
                                </strong>
                                <small>
                                  {dayFmt.format(new Date(e.at))} · cupom {e.order.couponCode} · venda de {formatBRL(e.order.totalCents)}
                                  {!e.counts && ` · ${orderStatusLabel[e.order.status].toLowerCase()}, não conta`}
                                </small>
                              </>
                            ) : (
                              <>
                                <strong>Repasse{e.note ? ` · ${e.note}` : ''}</strong>
                                <small>
                                  {dayFmt.format(new Date(e.at))}
                                  {e.user ? ` · registrado por ${e.user}` : ''}
                                </small>
                              </>
                            )}
                          </span>
                          <span className="ledger-amount num">
                            <strong>{!e.counts ? '—' : `${e.kind === 'sale' ? '+' : '−'} ${formatBRL(e.amountCents)}`}</strong>
                            <small>saldo {formatBRL(e.balanceCents)}</small>
                          </span>
                          {e.kind === 'payout' && owner && (
                            <button type="button" className="icon-btn ledger-undo" aria-label="Desfazer repasse" title="Desfazer repasse" onClick={() => void undoPayout(e)}>
                              <Icon name="x" size={14} />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </section>
        </div>

        <div>
          <section className="card reveal" style={stagger(6)}>
            <div className="card-head">
              <h2>Cupons</h2>
            </div>
            {p.coupons.length === 0 ? (
              <p className="muted">Nenhum cupom. Ao criar ou editar um cupom, escolha este parceiro.</p>
            ) : (
              <ul className="partner-coupons">
                {p.coupons.map((c) => (
                  <li key={c.id}>
                    <Link viewTransition to={`/cupons?busca=${c.code}`} className="coupon-tag">
                      {c.code}
                    </Link>
                    <span className="muted">{couponValue(c)}</span>
                    <span className="muted num">
                      {c.usedCount} {c.usedCount === 1 ? 'uso' : 'usos'}
                    </span>
                    <span className={couponStateChip[c.state]}>{couponStateLabel[c.state]}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card reveal" style={stagger(7)}>
            <div className="card-head">
              <h2>Contato e pagamento</h2>
            </div>
            <ul className="facts">
              {p.contactName && (
                <li>
                  <Icon name="users" size={16} />
                  <span>{p.contactName}</span>
                </li>
              )}
              {p.email && (
                <li>
                  <Icon name="mail" size={16} />
                  <a className="link" href={`mailto:${p.email}`}>
                    {p.email}
                  </a>
                </li>
              )}
              {p.phone && (
                <li>
                  <Icon name="phone" size={16} />
                  <span>
                    {formatPhone(p.phone)} ·{' '}
                    <a className="link" href={whatsappUrl(p.phone)} target="_blank" rel="noreferrer">
                      WhatsApp
                    </a>
                  </span>
                </li>
              )}
              {p.document && (
                <li>
                  <Icon name="card" size={16} />
                  <span>
                    {p.document.length === 14 ? 'CNPJ' : 'CPF'} {formatDocument(p.document)}
                  </span>
                </li>
              )}
              <li>
                <Icon name="money" size={16} />
                <span>{p.pixKey ? `Pix: ${p.pixKey}` : 'Sem chave Pix cadastrada'}</span>
              </li>
              <li>
                <Icon name="history" size={16} />
                <span>Parceiro desde {dateLabel(p.createdAt)}</span>
              </li>
            </ul>
            {p.notes && <p className="partner-notes">{p.notes}</p>}
          </section>
        </div>
      </div>

      {dialog === 'edit' && (
        <PartnerDialog
          partner={p}
          onClose={() => setDialog(null)}
          onSaved={reload}
          onDeleted={() => navigate('/cupons?vista=parceiros', { viewTransition: true })}
        />
      )}
      {dialog === 'payout' && <PayoutDialog partner={p} onClose={() => setDialog(null)} onDone={reload} />}
    </>
  )
}

// ---------- Cadastro ----------

const kindOptions: { value: PartnerKind; label: string }[] = [
  { value: 'store', label: 'Loja' },
  { value: 'creator', label: 'Influenciador(a)' },
  { value: 'company', label: 'Empresa' },
]

function PartnerDialog({
  partner,
  onClose,
  onSaved,
  onDeleted,
}: {
  partner: PartnerRow | null
  onClose: () => void
  onSaved: (p: PartnerRow) => void
  onDeleted?: () => void
}) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [f, setF] = useState<PartnerFields>({
    name: partner?.name ?? '',
    kind: partner?.kind ?? 'store',
    contactName: partner?.contactName ?? '',
    email: partner?.email ?? '',
    phone: partner?.phone ?? '',
    document: partner?.document ?? '',
    pixKey: partner?.pixKey ?? '',
    commissionBps: partner?.commissionBps ?? 1000,
    notes: partner?.notes ?? '',
    active: partner?.active ?? true,
  })
  const [commission, setCommission] = useState(partner ? String(partner.commissionBps / 100).replace('.', ',') : '10')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof PartnerFields>(k: K, v: PartnerFields[K]) => {
    setF((x) => ({ ...x, [k]: v }))
    setErrors((e) => ({ ...e, [k]: '' }))
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    const pct = Number(commission.replace(',', '.') || '0')
    const e: Record<string, string> = {}
    if (f.name.trim().length < 2) e.name = 'Informe o nome do parceiro.'
    if (!(pct >= 0 && pct <= 50)) e.commissionBps = 'De 0 a 50%.'
    setErrors(e)
    setError('')
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      const body = { ...f, commissionBps: Math.round(pct * 100) }
      const res = partner ? await updatePartner(partner.id, body) : await createPartner(body)
      onSaved(res)
      toast(partner ? 'Parceiro salvo' : `${res.name} cadastrado`)
      sheet.close()
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields)
        setError(err.message)
      } else setError('Não foi possível salvar agora.')
      setSaving(false)
    }
  }

  async function onDelete() {
    if (!partner || !confirm(`Excluir ${partner.name}? Só dá para excluir parceiro sem cupons nem histórico.`)) return
    setSaving(true)
    try {
      await deletePartner(partner.id)
      toast(`${partner.name} excluído`)
      sheet.close()
      onDeleted?.()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível excluir agora.')
      setSaving(false)
    }
  }

  const field = (key: string) => ({ 'data-invalid': errors[key] ? '' : undefined })
  const err = (key: string) => errors[key] && <span className="field-error">{errors[key]}</span>
  const text = (key: 'contactName' | 'email' | 'phone' | 'document' | 'pixKey', label: string, extra: object = {}) => (
    <div className="field" {...field(key)}>
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <div className="input input-sm">
        <input id={`${id}-${key}`} value={f[key]} onChange={(e) => set(key, e.target.value)} {...extra} />
      </div>
      {err(key)}
    </div>
  )

  return (
    <dialog ref={sheet.ref} className="sheet" aria-labelledby={`${id}-title`} {...sheet.props}>
      <form method="dialog" className="sheet-close">
        <button type="submit" className="icon-btn" aria-label="Fechar">
          ×
        </button>
      </form>
      <header className="sheet-head">
        <span className="kpi-label">{partner ? 'Editar parceiro' : 'Novo parceiro'}</span>
        <h2 id={`${id}-title`}>{partner ? partner.name : 'Cadastrar parceiro'}</h2>
        <p className="muted">Quem divulga cupons da loja e ganha comissão nas vendas com eles.</p>
      </header>
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}
        <div className="field" {...field('name')}>
          <label htmlFor={`${id}-name`}>Nome</label>
          <div className="input input-sm">
            <input id={`${id}-name`} value={f.name} maxLength={120} autoFocus={!partner} placeholder="Ex.: Ótica Visão Clara ou @lari.oculos" onChange={(e) => set('name', e.target.value)} />
          </div>
          {err('name')}
        </div>
        <div className="field">
          <span className="field-label">Tipo</span>
          <Segmented label="Tipo de parceiro" options={kindOptions} value={f.kind} onChange={(v) => set('kind', v)} />
        </div>
        <div className="field" {...field('commissionBps')}>
          <label htmlFor={`${id}-commission`}>Comissão</label>
          <div className="input input-sm">
            <input id={`${id}-commission`} inputMode="decimal" value={commission} onChange={(e) => setCommission(e.target.value.replace(/[^\d,]/g, '').slice(0, 5))} />
            <span className="prefix">%</span>
          </div>
          {err('commissionBps') || (
            <span className="field-hint">Sobre o valor dos produtos com desconto, sem o frete. Use 0 para parceria sem comissão.</span>
          )}
        </div>
        <div className="coupon-form-row">
          {text('contactName', 'Pessoa de contato', { maxLength: 120 })}
          {text('phone', 'Telefone', { inputMode: 'tel', placeholder: '(11) 99999-9999' })}
        </div>
        {text('email', 'E-mail', { type: 'email', inputMode: 'email' })}
        <div className="coupon-form-row">
          {text('document', 'CNPJ ou CPF', { inputMode: 'numeric' })}
          {text('pixKey', 'Chave Pix', { maxLength: 140, placeholder: 'para os repasses' })}
        </div>
        <div className="field">
          <label htmlFor={`${id}-notes`}>Anotações</label>
          <textarea id={`${id}-notes`} className="textarea" style={{ minHeight: 90 }} maxLength={1000} value={f.notes} placeholder="Combinados da parceria, prazo de pagamento…" onChange={(e) => set('notes', e.target.value)} />
        </div>
        {partner && (
          <label className="check">
            <input type="checkbox" checked={!f.active} onChange={(e) => set('active', !e.target.checked)} />
            <span className="check-box" aria-hidden="true">
              <Icon name="check" size={14} strokeWidth={2.6} />
            </span>
            Parceria encerrada (o histórico continua aqui)
          </label>
        )}
        <div className="form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            {saving ? 'Salvando…' : partner ? 'Salvar' : 'Cadastrar parceiro'}
          </button>
          {partner && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={saving} onClick={() => void onDelete()}>
              Excluir
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}

// ---------- Repasse ----------

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())

function PayoutDialog({ partner, onClose, onDone }: { partner: Partner; onClose: () => void; onDone: () => void }) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [amount, setAmount] = useState(centsToInput(partner.balanceCents))
  const [day, setDay] = useState(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const cents = parseBRL(amount)
  const after = partner.balanceCents - (cents ?? 0)

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    if (!cents) return setError('Informe o valor do repasse.')
    if (after < 0) return setError(`O repasse passa do saldo a pagar (${formatBRL(partner.balanceCents)}).`)
    setSaving(true)
    setError('')
    try {
      // Meio-dia em Brasília: a data escolhida não muda com o fuso.
      await addPayout(partner.id, { amountCents: cents, paidAt: new Date(`${day}T12:00:00-03:00`).toISOString(), note: note.trim() })
      toast(`Repasse de ${formatBRL(cents)} registrado`)
      onDone()
      sheet.close()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível registrar agora.')
      setSaving(false)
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
        <span className="kpi-label">{partner.name}</span>
        <h2 id={`${id}-title`}>Registrar repasse</h2>
        <p className="muted">Anote aqui o que você já pagou ao parceiro por Pix ou transferência.</p>
        <div className="sheet-stats" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div>
            <span>A pagar</span>
            <strong className="num">{formatBRL(partner.balanceCents)}</strong>
          </div>
          <div>
            <span>Já pago</span>
            <strong className="num">{formatBRL(partner.paidCents)}</strong>
          </div>
        </div>
        <p className="muted" style={{ margin: '12px 0 0', fontSize: 14 }}>
          {partner.pixKey ? (
            <>
              Chave Pix: <strong style={{ color: 'var(--ink)', wordBreak: 'break-all' }}>{partner.pixKey}</strong>
            </>
          ) : (
            'Sem chave Pix cadastrada. Dá para adicionar em Editar.'
          )}
        </p>
      </header>
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}
        <div className="coupon-form-row">
          <div className="field">
            <label htmlFor={`${id}-amount`}>Valor pago</label>
            <div className="input input-sm">
              <span className="prefix">R$</span>
              <input id={`${id}-amount`} inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label htmlFor={`${id}-day`}>Pago em</label>
            <div className="input input-sm">
              <input id={`${id}-day`} type="date" max={today()} value={day} onChange={(e) => setDay(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="field">
          <label htmlFor={`${id}-note`}>Observação</label>
          <div className="input input-sm">
            <input id={`${id}-note`} maxLength={300} placeholder="Ex.: Pix referente a novembro" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <div className="sheet-preview" data-invalid={after < 0 || undefined}>
          {after < 0 ? (
            `Passa do saldo em ${formatBRL(-after)}.`
          ) : (
            <>
              Saldo depois do repasse: <strong className="num">{formatBRL(after)}</strong>
            </>
          )}
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            {saving ? 'Registrando…' : 'Registrar repasse'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
