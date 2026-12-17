import { formatBRL } from '@opta/shared'
import { type FormEvent, useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { Stat } from '../components/Stat.tsx'
import { ApiError } from '../lib/api.ts'
import {
  type Coupon,
  type CouponFields,
  type CouponType,
  couponStateChip,
  couponStateLabel,
  couponTypeLabel,
  couponValue,
  createCoupon,
  dayToIso,
  deleteCoupon,
  isoToDay,
  listCoupons,
  randomCode,
  updateCoupon,
  validityLabel,
} from '../lib/coupons.ts'
import { centsToInput, parseBRL } from '../lib/money.ts'
import { stagger } from '../lib/motion.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'
import { listPartners, percentLabel } from '../lib/partners.ts'
import { useSheet } from '../lib/useSheet.ts'
import { PartnersView } from './Partners.tsx'

type Filter = '' | 'active' | 'scheduled' | 'paused' | 'ended'

const filters: { value: Filter; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'active', label: 'Valendo' },
  { value: 'scheduled', label: 'Agendados' },
  { value: 'paused', label: 'Pausados' },
  { value: 'ended', label: 'Encerrados' },
]

const matches = (c: Coupon, f: Filter) =>
  !f || (f === 'ended' ? c.state === 'expired' || c.state === 'exhausted' : c.state === f)

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Regras do cupom em frases curtas, para o tíquete. */
function rules(c: CouponFields) {
  const list: string[] = []
  if (c.minSubtotalCents > 0) list.push(`Acima de ${formatBRL(c.minSubtotalCents).replace(/,00$/, '')}`)
  if (c.firstOrderOnly) list.push('Só na 1ª compra')
  if (c.oncePerCustomer) list.push('1 vez por cliente')
  const when = validityLabel(c)
  if (when) list.push(upperFirst(when))
  return list
}

/** Cupons da loja e, na outra aba, os parceiros que divulgam cupons. */
export function Coupons() {
  const [params, setParams] = useSearchParams()
  const view = params.get('vista') === 'parceiros' ? 'parceiros' : 'cupons'
  const [creating, setCreating] = useState(false)

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Cupons</h1>
          <p>{view === 'cupons' ? 'Descontos que o cliente digita no checkout da loja.' : 'Quem divulga seus cupons, quanto vendeu e quanto de comissão você deve.'}</p>
        </div>
        <div className="page-head-actions">
          <Segmented
            role="tablist"
            label="Cupons ou parceiros"
            options={[
              { value: 'cupons', label: 'Cupons' },
              { value: 'parceiros', label: 'Parceiros' },
            ]}
            value={view}
            onChange={(v) => setParams(v === 'cupons' ? {} : { vista: 'parceiros' }, { replace: true, viewTransition: true })}
          />
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            <Icon name="plus" size={16} strokeWidth={2.2} /> {view === 'cupons' ? 'Novo cupom' : 'Novo parceiro'}
          </button>
        </div>
      </div>
      {view === 'cupons' ? (
        <CouponsView creating={creating} onCreated={() => setCreating(false)} />
      ) : (
        <PartnersView creating={creating} onCreated={() => setCreating(false)} />
      )}
    </>
  )
}

/** Cupons como tíquetes: o canhoto mostra o desconto; o corpo, o código, as regras e o resultado. */
function CouponsView({ creating, onCreated }: { creating: boolean; onCreated: () => void }) {
  const [params, setParams] = useSearchParams()
  const raw = params.get('situacao') ?? ''
  const filter = (filters.some((f) => f.value === raw) ? raw : '') as Filter
  const [search, setSearch] = useState(params.get('busca') ?? '')
  const [editing, setEditing] = useState<Coupon | 'new' | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const { data, error, set } = useLoad('coupons', listCoupons, 'Não foi possível carregar os cupons.')

  /** Troca (ou tira) um cupom da lista sem recarregar a tela. */
  function replace(next: Coupon | null, removedId?: string) {
    if (!data) return
    let items = data.items.filter((c) => c.id !== removedId)
    if (next) items = items.some((c) => c.id === next.id) ? items.map((c) => (c.id === next.id ? next : c)) : [next, ...items]
    set({ items, summary: { ...data.summary, active: items.filter((c) => c.state === 'active').length } })
  }

  async function toggle(c: Coupon) {
    setBusy(c.id)
    try {
      const res = await updateCoupon(c.id, { active: !c.active })
      replace(res)
      toast(res.active ? `${res.code} voltou a valer` : `${res.code} pausado`)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível mudar o cupom agora.')
    } finally {
      setBusy(null)
    }
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code)
      toast.info(`Código ${code} copiado`)
    } catch {
      toast.error('Não deu para copiar. Selecione o código e copie.')
    }
  }

  const s = data?.summary
  const q = search.trim().toUpperCase()
  const shown = data?.items.filter((c) => matches(c, filter) && (!q || c.code.includes(q) || c.description.toUpperCase().includes(q))) ?? []

  return (
    <>
      <div className="grid grid-kpi stat-row">
        <Stat i={1} icon="percent" label="Cupons valendo" value={s?.active ?? null} note={data ? `${data.items.length} no total` : undefined} />
        <Stat
          i={2}
          icon="bag"
          label="Vendas com cupom"
          value={s?.orders ?? null}
          note={s ? `${Math.round(s.share * 100)}% das vendas da loja` : undefined}
        />
        <Stat i={3} icon="money" label="Vendido com cupom" value={s?.revenueCents ?? null} format={(v) => formatBRL(Math.round(v))} note="pedidos pagos" />
        <Stat i={4} icon="ticket" label="Desconto dado" value={s?.discountCents ?? null} format={(v) => formatBRL(Math.round(v))} note="o que a loja deixou de cobrar" />
      </div>

      <div className="list-tools toolbar reveal" style={stagger(5)}>
        <label className="search">
          <Icon name="search" size={17} strokeWidth={2} />
          <span className="sr-only">Buscar cupons</span>
          <input type="search" placeholder="Código ou anotação" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <Segmented
          scroll
          label="Filtrar cupons"
          options={filters}
          value={filter}
          onChange={(v) => setParams(v ? { situacao: v } : {}, { replace: true })}
        />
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
      ) : shown.length === 0 ? (
        <section className="card empty reveal">
          <span className="empty-icon">
            <Icon name="percent" size={26} />
          </span>
          <h2>{data.items.length ? 'Nenhum cupom aqui' : 'Nenhum cupom ainda'}</h2>
          <p>
            {data.items.length
              ? 'Mude o filtro ou a busca para ver os outros cupons.'
              : 'Crie um código de desconto para divulgar no Instagram, mandar para clientes ou usar numa campanha.'}
          </p>
          {!data.items.length && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>
              <Icon name="plus" size={15} strokeWidth={2.2} /> Criar o primeiro cupom
            </button>
          )}
        </section>
      ) : (
        <ul className="coupons">
          {shown.map((c, i) => {
            const list = rules(c)
            const pct = c.maxUses ? Math.min(100, Math.round((c.usedCount / c.maxUses) * 100)) : 0
            return (
              <li key={c.id} className="coupon reveal" data-state={c.state} style={stagger(i + 6)}>
                <div className="coupon-stub">
                  <strong className="coupon-value num" data-long={couponValue(c).length > 5 || undefined}>
                    {couponValue(c)}
                  </strong>
                  <span>{couponTypeLabel[c.type]}</span>
                </div>
                <div className="coupon-body">
                  <div className="coupon-top">
                    <button type="button" className="coupon-code" onClick={() => void copy(c.code)} title="Copiar código">
                      <span>{c.code}</span>
                      <Icon name="copy" size={14} />
                    </button>
                    <span className={couponStateChip[c.state]}>{couponStateLabel[c.state]}</span>
                  </div>
                  {c.description && <p className="coupon-desc">{c.description}</p>}
                  {c.partner && (
                    <Link viewTransition to={`/cupons/parceiros/${c.partner.id}`} className="coupon-partner">
                      <Icon name="users" size={14} /> {c.partner.name}
                    </Link>
                  )}
                  <ul className="coupon-rules">
                    {list.length ? list.map((r) => <li key={r}>{r}</li>) : <li>Vale em qualquer compra</li>}
                  </ul>
                  <div className="coupon-usage">
                    <div>
                      <span className="num">
                        {c.maxUses ? `${c.usedCount} de ${c.maxUses} usos` : `${c.usedCount} ${c.usedCount === 1 ? 'uso' : 'usos'}`}
                      </span>
                      <span className="num">{c.stats.orders ? `${formatBRL(c.stats.revenueCents)} em vendas` : 'Nenhuma venda ainda'}</span>
                    </div>
                    {c.maxUses != null && (
                      <div className="meter" aria-hidden="true">
                        <i style={stagger(i, { '--w': `${Math.max(pct, c.usedCount ? 3 : 0)}%` })} />
                      </div>
                    )}
                  </div>
                  <div className="coupon-actions">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(c)}>
                      Editar
                    </button>
                    {/* Expirado não tem o que pausar: para voltar, edite a data final. */}
                    {!(c.active && c.state === 'expired') && (
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busy === c.id} onClick={() => void toggle(c)}>
                        {c.active ? 'Pausar' : 'Reativar'}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {(editing || creating) && (
        <CouponDialog
          coupon={editing && editing !== 'new' ? editing : null}
          onClose={() => {
            setEditing(null)
            onCreated()
          }}
          onSaved={(c) => replace(c)}
          onDeleted={(id) => replace(null, id)}
        />
      )}
    </>
  )
}

// ---------- Criar e editar ----------

const typeOptions: { value: CouponType; label: string }[] = [
  { value: 'percent', label: 'Porcentagem' },
  { value: 'fixed', label: 'Valor fixo' },
  { value: 'free_shipping', label: 'Frete grátis' },
]

function CouponDialog({
  coupon,
  onClose,
  onSaved,
  onDeleted,
}: {
  coupon: Coupon | null
  onClose: () => void
  onSaved: (c: Coupon) => void
  onDeleted: (id: string) => void
}) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [code, setCode] = useState(coupon?.code ?? '')
  const [type, setType] = useState<CouponType>(coupon?.type ?? 'percent')
  const [percent, setPercent] = useState(coupon?.type === 'percent' ? String(coupon.value) : '10')
  const [amount, setAmount] = useState(coupon?.type === 'fixed' ? centsToInput(coupon.value) : '')
  const [min, setMin] = useState(coupon?.minSubtotalCents ? centsToInput(coupon.minSubtotalCents) : '')
  const [maxUses, setMaxUses] = useState(coupon?.maxUses ? String(coupon.maxUses) : '')
  const [starts, setStarts] = useState(isoToDay(coupon?.startsAt ?? null))
  const [ends, setEnds] = useState(isoToDay(coupon?.endsAt ?? null))
  const [once, setOnce] = useState(coupon?.oncePerCustomer ?? false)
  const [first, setFirst] = useState(coupon?.firstOrderOnly ?? false)
  const [description, setDescription] = useState(coupon?.description ?? '')
  const [partnerId, setPartnerId] = useState(coupon?.partnerId ?? '')
  const partners = useLoad('partners', listPartners, 'Não foi possível carregar os parceiros.')
  // Encerrados só aparecem se já estiverem neste cupom.
  const partnerOptions = partners.data?.items.filter((p) => p.active || p.id === coupon?.partnerId) ?? []
  const partner = partnerOptions.find((p) => p.id === partnerId)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const value = type === 'percent' ? Number(percent) || 0 : type === 'fixed' ? (parseBRL(amount) ?? 0) : 0
  const minCents = parseBRL(min) ?? 0
  const used = (coupon?.usedCount ?? 0) > 0 || (coupon?.stats.orders ?? 0) > 0

  function check() {
    const e: Record<string, string> = {}
    if (!/^[A-Z0-9_-]{3,30}$/.test(code)) e.code = 'De 3 a 30 letras, números, hífen ou sublinhado.'
    if (type === 'percent' && !(Number.isInteger(Number(percent)) && value >= 1 && value <= 100)) e.value = 'De 1 a 100.'
    if (type === 'fixed' && !(value >= 1)) e.value = 'Informe o valor, ex.: 30,00.'
    if (min && parseBRL(min) == null) e.minSubtotalCents = 'Valor inválido.'
    if (maxUses && !(Number.isInteger(Number(maxUses)) && Number(maxUses) >= 1)) e.maxUses = 'Um número a partir de 1.'
    if (starts && ends && ends < starts) e.endsAt = 'O fim vem depois do início.'
    return e
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    const e = check()
    setErrors(e)
    setError('')
    if (Object.keys(e).length) return
    const body: CouponFields = {
      code,
      description: description.trim(),
      type,
      value,
      minSubtotalCents: minCents,
      maxUses: maxUses ? Number(maxUses) : null,
      oncePerCustomer: once,
      firstOrderOnly: first,
      startsAt: dayToIso(starts, 'start'),
      endsAt: dayToIso(ends, 'end'),
      active: coupon?.active ?? true,
      partnerId: partnerId || null,
    }
    setSaving(true)
    try {
      const res = coupon ? await updateCoupon(coupon.id, body) : await createCoupon(body)
      onSaved(res)
      toast(coupon ? `Cupom ${res.code} salvo` : `Cupom ${res.code} criado`)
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
    if (!coupon) return
    if (!confirmDelete) return setConfirmDelete(true)
    setSaving(true)
    try {
      await deleteCoupon(coupon.id)
      onDeleted(coupon.id)
      toast(`Cupom ${coupon.code} excluído`)
      sheet.close()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível excluir agora.')
      setSaving(false)
      setConfirmDelete(false)
    }
  }

  // Resumo em uma frase do que o cliente ganha.
  const gives =
    type === 'percent'
      ? `${value || '…'}% de desconto nos produtos`
      : type === 'fixed'
        ? `${value ? formatBRL(value) : 'R$ …'} de desconto nos produtos`
        : 'frete grátis'
  const extra = [
    minCents ? `em compras a partir de ${formatBRL(minCents)}` : '',
    first ? 'só na primeira compra' : '',
    once ? 'uma vez por cliente' : '',
  ].filter(Boolean)
  const when = validityLabel({ startsAt: dayToIso(starts, 'start'), endsAt: dayToIso(ends, 'end') })

  const field = (key: string) => ({ 'data-invalid': errors[key] ? '' : undefined })
  const err = (key: string) => errors[key] && <span className="field-error">{errors[key]}</span>

  return (
    <dialog ref={sheet.ref} className="sheet" aria-labelledby={`${id}-title`} {...sheet.props}>
      <form method="dialog" className="sheet-close">
        <button type="submit" className="icon-btn" aria-label="Fechar">
          ×
        </button>
      </form>
      <header className="sheet-head">
        <span className="kpi-label">{coupon ? 'Editar cupom' : 'Novo cupom'}</span>
        <h2 id={`${id}-title`}>{coupon ? coupon.code : 'Criar cupom de desconto'}</h2>
        {coupon && (
          <p className="muted">
            {coupon.usedCount} {coupon.usedCount === 1 ? 'uso' : 'usos'} · {formatBRL(coupon.stats.revenueCents)} em vendas
          </p>
        )}
      </header>

      <form className="form-stack" onSubmit={onSubmit} noValidate>
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}

        <div className="field" {...field('code')}>
          <label htmlFor={`${id}-code`}>Código</label>
          <div className="coupon-code-input">
            <div className="input input-sm">
              <input
                id={`${id}-code`}
                value={code}
                maxLength={30}
                autoFocus={!coupon}
                autoComplete="off"
                spellCheck={false}
                placeholder="Ex.: BEMVINDA10"
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
                  setErrors((e) => ({ ...e, code: '' }))
                }}
              />
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCode(randomCode())}>
              Gerar
            </button>
          </div>
          {err('code') || <span className="field-hint">É o que o cliente digita. Letras maiúsculas e números, sem espaço.</span>}
        </div>

        <div className="field">
          <span className="field-label" id={`${id}-type`}>
            Tipo de desconto
          </span>
          <Segmented label="Tipo de desconto" options={typeOptions} value={type} onChange={setType} />
        </div>

        <div className="coupon-form-row">
          {type !== 'free_shipping' && (
            <div className="field" {...field('value')}>
              <label htmlFor={`${id}-value`}>{type === 'percent' ? 'Porcentagem' : 'Valor do desconto'}</label>
              <div className="input input-sm">
                {type === 'fixed' && <span className="prefix">R$</span>}
                {type === 'percent' ? (
                  <input id={`${id}-value`} inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value.replace(/\D/g, '').slice(0, 3))} />
                ) : (
                  <input id={`${id}-value`} inputMode="decimal" placeholder="30,00" value={amount} onChange={(e) => setAmount(e.target.value)} />
                )}
                {type === 'percent' && <span className="prefix">%</span>}
              </div>
              {err('value')}
            </div>
          )}
          <div className="field" {...field('minSubtotalCents')}>
            <label htmlFor={`${id}-min`}>Compra mínima</label>
            <div className="input input-sm">
              <span className="prefix">R$</span>
              <input id={`${id}-min`} inputMode="decimal" placeholder="sem mínimo" value={min} onChange={(e) => setMin(e.target.value)} />
            </div>
            {err('minSubtotalCents')}
          </div>
        </div>

        <div className="coupon-form-row">
          <div className="field" {...field('startsAt')}>
            <label htmlFor={`${id}-starts`}>Começa em</label>
            <div className="input input-sm">
              <input id={`${id}-starts`} type="date" value={starts} onChange={(e) => setStarts(e.target.value)} />
            </div>
            {err('startsAt')}
          </div>
          <div className="field" {...field('endsAt')}>
            <label htmlFor={`${id}-ends`}>Termina em</label>
            <div className="input input-sm">
              <input id={`${id}-ends`} type="date" value={ends} min={starts || undefined} onChange={(e) => setEnds(e.target.value)} />
            </div>
            {err('endsAt')}
          </div>
        </div>

        <div className="field" {...field('maxUses')}>
          <label htmlFor={`${id}-max`}>Limite de usos</label>
          <div className="input input-sm">
            <input
              id={`${id}-max`}
              inputMode="numeric"
              placeholder="sem limite"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, '').slice(0, 7))}
            />
          </div>
          {err('maxUses') || <span className="field-hint">Quantos pedidos podem usar o cupom no total. Pedido cancelado devolve o uso.</span>}
        </div>

        <div className="coupon-checks">
          <label className="check">
            <input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} />
            <span className="check-box" aria-hidden="true">
              <Icon name="check" size={14} strokeWidth={2.6} />
            </span>
            Só para a primeira compra na loja
          </label>
          <label className="check">
            <input type="checkbox" checked={once} onChange={(e) => setOnce(e.target.checked)} />
            <span className="check-box" aria-hidden="true">
              <Icon name="check" size={14} strokeWidth={2.6} />
            </span>
            Cada cliente usa uma vez só
          </label>
        </div>

        <div className="field" {...field('partnerId')}>
          <label htmlFor={`${id}-partner`}>Parceiro</label>
          <div className="input input-sm select">
            <select id={`${id}-partner`} value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
              <option value="">Nenhum: cupom da própria loja</option>
              {partnerOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.commissionBps ? ` (comissão de ${percentLabel(p.commissionBps)})` : ''}
                </option>
              ))}
            </select>
          </div>
          {err('partnerId') || (
            <span className="field-hint">
              {partnerOptions.length
                ? 'As vendas com este cupom entram no extrato do parceiro.'
                : 'Cadastre parceiros na aba Parceiros para vincular cupons a eles.'}
            </span>
          )}
        </div>

        <div className="field">
          <label htmlFor={`${id}-desc`}>Anotação</label>
          <div className="input input-sm">
            <input
              id={`${id}-desc`}
              maxLength={140}
              placeholder="Ex.: Campanha de verão no Instagram"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <span className="field-hint">Só a equipe vê.</span>
        </div>

        <div className="sheet-preview">
          Quem digitar <strong>{code || '…'}</strong> no checkout ganha {gives}
          {extra.length ? `, ${extra.join(', ')}` : ''}.{when ? ` Vale ${when}.` : ' Vale até você pausar.'}
          {partner && (partner.commissionBps ? ` ${partner.name} ganha ${percentLabel(partner.commissionBps)} de comissão em cada venda.` : ` As vendas entram no extrato de ${partner.name}.`)}
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            {saving ? 'Salvando…' : coupon ? 'Salvar' : 'Criar cupom'}
          </button>
          {coupon &&
            (used ? (
              <span className="field-hint">Já usado em pedidos: para tirar do ar, pause.</span>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" disabled={saving} onClick={() => void onDelete()}>
                {confirmDelete ? 'Confirmar exclusão' : 'Excluir'}
              </button>
            ))}
        </div>
      </form>
    </dialog>
  )
}
