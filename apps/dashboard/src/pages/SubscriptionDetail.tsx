import { formatBRL } from '@opta/shared'
import { type FormEvent, useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { ApiError } from '../lib/api.ts'
import { initials } from '../lib/auth.ts'
import { stagger } from '../lib/motion.ts'
import { dateTimeLabel, formatCpf, formatPhone, formatZip, orderStatusChip, orderStatusLabel, whatsappUrl } from '../lib/orders.ts'
import {
  cancelSubscription,
  canceledByLabel,
  dayLabel,
  getSubscription,
  type SubscriptionDetail as Detail,
  subscriptionStatusChip,
  subscriptionStatusLabel,
} from '../lib/subscriptions.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'
import { useSheet } from '../lib/useSheet.ts'

/** Uma assinatura: quem assina, o que recebe, quanto paga e cada mês cobrado (com o pedido de envio). */
export function SubscriptionDetail() {
  const { id = '' } = useParams()
  const { data: sub, error, set } = useLoad<Detail>(id, () => getSubscription(id), 'Não foi possível carregar a assinatura.')
  const [canceling, setCanceling] = useState(false)

  if (error) {
    return (
      <section className="card empty reveal">
        <span className="empty-icon">
          <Icon name="alert" size={26} />
        </span>
        <h2>Assinatura não encontrada</h2>
        <p>{error}</p>
        <Link viewTransition to="/assinaturas" className="btn btn-ghost btn-sm">
          Voltar às assinaturas
        </Link>
      </section>
    )
  }
  if (!sub) {
    return (
      <div className="loading-block">
        <span className="spinner" aria-label="Carregando" />
      </div>
    )
  }

  const a = sub.shipping.address
  const live = sub.status !== 'canceled'

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <Link viewTransition to="/assinaturas" className="link" style={{ fontSize: 14 }}>
            ← Assinaturas
          </Link>
          <h1>{sub.customer.name}</h1>
          <p className="head-meta">
            <span className={subscriptionStatusChip[sub.status]}>{subscriptionStatusLabel[sub.status]}</span>
            {sub.startedAt ? `Desde ${new Date(sub.startedAt).toLocaleDateString('pt-BR')}` : ''} · {formatBRL(sub.totalCents)} por mês
          </p>
        </div>
        <div className="page-head-actions">
          {live && (
            <button type="button" className="btn btn-ghost" onClick={() => setCanceling(true)}>
              Cancelar assinatura
            </button>
          )}
        </div>
      </div>

      {sub.status === 'past_due' && (
        <div className="notice reveal" style={stagger(1)}>
          <Icon name="alert" size={18} />
          O cartão foi recusado na última cobrança. O Asaas tenta de novo nos próximos dias; o pedido do mês só é criado quando a cobrança passar.
        </div>
      )}
      {sub.status === 'canceled' && (
        <div className="notice reveal" style={stagger(1)}>
          <Icon name="info" size={18} />
          Cancelada {sub.canceledBy ? canceledByLabel[sub.canceledBy] : ''}
          {sub.canceledAt ? ` em ${dateTimeLabel(sub.canceledAt)}` : ''}. Não há mais cobranças; os meses já pagos continuam valendo.
          {sub.cancelReason ? ` Motivo: ${sub.cancelReason}` : ''}
        </div>
      )}

      <div className="edit-grid">
        <div>
          <section className="card reveal" style={stagger(1)}>
            <div className="card-head">
              <h2>Produto</h2>
            </div>
            <ul className="order-items">
              <li>
                <span className="cell-product">
                  {sub.product.image ? (
                    <img src={sub.product.image} alt="" loading="lazy" />
                  ) : (
                    <span className="no-img">
                      <Icon name="tag" size={18} />
                    </span>
                  )}
                  <span>
                    <Link viewTransition to={`/produtos/${sub.product.id}`}>
                      <strong>{sub.product.name}</strong>
                    </Link>
                    <small>{sub.product.variantLabel || 'Variação única'} · 1 por mês</small>
                  </span>
                </span>
                <span />
                <strong className="num">{formatBRL(sub.priceCents)}</strong>
              </li>
            </ul>
            <div className="payout num">
              <div>
                <span>Produto</span>
                <span>{formatBRL(sub.priceCents)}</span>
              </div>
              <div>
                <span>Frete (fixado na adesão)</span>
                <span>{sub.shippingCents ? formatBRL(sub.shippingCents) : 'Grátis'}</span>
              </div>
              <div className="total">
                <span>Mensalidade</span>
                <span>{formatBRL(sub.totalCents)}</span>
              </div>
            </div>
            <span className="card-note">
              Cobrada no cartão {sub.card.brand ? `${sub.card.brand} ` : ''}final {sub.card.last4 || '····'}. Comissão Opta (2%) retida pelo Asaas em cada mês.
            </span>
          </section>

          <section className="card reveal" style={stagger(2)}>
            <div className="card-head">
              <h2>Meses</h2>
              <span className="muted" style={{ fontSize: 13 }}>
                {live && sub.nextChargeDate ? `Próxima cobrança em ${dayLabel(sub.nextChargeDate)}` : `${sub.cyclesPaid} ${sub.cyclesPaid === 1 ? 'mês pago' : 'meses pagos'}`}
              </span>
            </div>
            {sub.cycles.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                Nenhum mês pago ainda. Quando a cobrança passar, o pedido de envio aparece aqui e no quadro de pedidos.
              </p>
            ) : (
              <ol className="sub-cycles">
                {sub.cycles.map((c) => (
                  <li key={c.cycle}>
                    <span className="sub-cycle-n num">Mês {c.cycle}</span>
                    <span className="muted num">{c.paidAt ? `pago em ${new Date(c.paidAt).toLocaleDateString('pt-BR')}` : `vencimento ${dayLabel(c.dueDate)}`}</span>
                    {c.order ? (
                      <span className="sub-cycle-order">
                        <Link viewTransition to={`/pedidos/${c.order.id}`} className="link num">
                          Pedido #{c.order.number}
                        </Link>
                        <span className={orderStatusChip[c.order.status]}>{orderStatusLabel[c.order.status]}</span>
                      </span>
                    ) : (
                      <span className="muted">Criando o pedido…</span>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <div>
          <section className="card reveal" style={stagger(2)}>
            <div className="card-head">
              <h2>Assinante</h2>
            </div>
            <Link viewTransition to={`/clientes/${sub.customer.id}`} className="person">
              <span className="avatar">{initials(sub.customer.name)}</span>
              <span>
                <strong>{sub.customer.name}</strong>
                <small>Ver ficha do cliente</small>
              </span>
            </Link>
            <ul className="facts">
              <li>
                <Icon name="mail" size={16} />
                <a className="link" href={`mailto:${sub.customer.email}`}>
                  {sub.customer.email}
                </a>
              </li>
              {sub.customer.phone && (
                <li>
                  <Icon name="phone" size={16} />
                  <span>
                    {formatPhone(sub.customer.phone)} ·{' '}
                    <a className="link" href={whatsappUrl(sub.customer.phone)} target="_blank" rel="noreferrer">
                      WhatsApp
                    </a>
                  </span>
                </li>
              )}
              {sub.customer.document && (
                <li>
                  <Icon name="ticket" size={16} />
                  <span>CPF {formatCpf(sub.customer.document)}</span>
                </li>
              )}
            </ul>
          </section>

          <section className="card reveal" style={stagger(3)}>
            <div className="card-head">
              <h2>Entrega mensal</h2>
            </div>
            <ul className="facts">
              <li>
                <Icon name="pin" size={16} />
                <span>
                  {a.recipient && (
                    <>
                      {a.recipient}
                      <br />
                    </>
                  )}
                  {a.street}, {a.number}
                  {a.complement ? ` · ${a.complement}` : ''}
                  <br />
                  {a.district} · {a.city}/{a.state}
                  <br />
                  CEP {formatZip(a.zip)}
                </span>
              </li>
              {sub.shipping.carrier && (
                <li>
                  <Icon name="truck" size={16} />
                  <span>
                    {sub.shipping.carrier} {sub.shipping.service}
                    {sub.shipping.deadlineDays != null && ` · até ${sub.shipping.deadlineDays} dias úteis`}
                  </span>
                </li>
              )}
            </ul>
          </section>
        </div>
      </div>

      {canceling && <CancelDialog sub={sub} onClose={() => setCanceling(false)} onDone={set} />}
    </>
  )
}

function CancelDialog({ sub, onClose, onDone }: { sub: Detail; onClose: () => void; onDone: (s: Detail) => void }) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const res = await cancelSubscription(sub.id, reason.trim())
      onDone(res)
      toast('Assinatura cancelada')
      sheet.close()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível cancelar agora.')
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
        <span className="kpi-label">{sub.product.name}</span>
        <h2 id={`${id}-title`}>Cancelar assinatura</h2>
        <p className="muted">
          {sub.customer.name} · {formatBRL(sub.totalCents)} por mês
        </p>
      </header>
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        {error && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {error}
          </div>
        )}
        <div className="field">
          <label htmlFor={`${id}-reason`}>Motivo (opcional)</label>
          <div className="input input-sm">
            <input
              id={`${id}-reason`}
              maxLength={300}
              placeholder="Ex.: pedido da cliente pelo WhatsApp"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        </div>
        <div className="sheet-preview" data-invalid="">
          O Asaas para de cobrar na hora e apaga as cobranças pendentes. Os meses já pagos continuam valendo: os pedidos deles seguem para envio.
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            {saving ? 'Cancelando…' : 'Cancelar assinatura'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
