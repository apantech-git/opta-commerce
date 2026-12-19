import { formatBRL } from '@opta/shared'
import { type FormEvent, useId, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { ApiError } from '../lib/api.ts'
import { initials } from '../lib/auth.ts'
import { stagger } from '../lib/motion.ts'
import {
  changeOrderStatus,
  dateTimeLabel,
  formatCpf,
  formatPhone,
  formatZip,
  getOrder,
  type Order,
  type OrderStatus,
  orderStatusChip,
  orderStatusLabel,
  paymentLabel,
  whatsappUrl,
} from '../lib/orders.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'
import { useSheet } from '../lib/useSheet.ts'

/** O que cada passo vira no histórico. */
const eventLabel: Record<OrderStatus, string> = {
  pending: 'Pedido feito',
  paid: 'Pagamento aprovado',
  preparing: 'Separação começou',
  shipped: 'Enviado',
  delivered: 'Entregue',
  canceled: 'Cancelado',
}

type Dialog = 'ship' | 'cancel' | null

export function OrderDetail() {
  const { id = '' } = useParams()
  const [version, setVersion] = useState(0)
  const { data: order, error, set } = useLoad<Order>(`${id}:${version}`, () => getOrder(id), 'Não foi possível carregar o pedido.')
  const [busy, setBusy] = useState(false)
  // Vindo do quadro com "Enviar", o painel de envio já abre.
  const [params, setParams] = useSearchParams()
  const [dialog, setDialog] = useState<Dialog>(() => (params.get('enviar') ? 'ship' : null))
  function closeDialog() {
    setDialog(null)
    if (params.has('enviar')) setParams({}, { replace: true })
  }

  async function move(status: 'preparing' | 'delivered') {
    if (!order) return
    setBusy(true)
    try {
      set(await changeOrderStatus(order.id, { status }))
      toast(status === 'preparing' ? `Pedido #${order.number} em separação` : `Pedido #${order.number} entregue`)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Não foi possível mudar o status agora.')
      setVersion((v) => v + 1)
    } finally {
      setBusy(false)
    }
  }

  if (error) {
    return (
      <section className="card empty reveal">
        <span className="empty-icon">
          <Icon name="alert" size={26} />
        </span>
        <h2>Pedido não encontrado</h2>
        <p>{error}</p>
        <Link viewTransition to="/pedidos" className="btn btn-ghost btn-sm">
          Voltar aos pedidos
        </Link>
      </section>
    )
  }
  if (!order) {
    return (
      <div className="loading-block">
        <span className="spinner" aria-label="Carregando" />
      </div>
    )
  }

  const { next } = order
  const a = order.shipping.address

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <Link viewTransition to="/pedidos" className="link" style={{ fontSize: 14 }}>
            ← Pedidos
          </Link>
          <h1>Pedido #{order.number}</h1>
          <p className="head-meta">
            <span className={orderStatusChip[order.status]}>{orderStatusLabel[order.status]}</span>
            {dateTimeLabel(order.placedAt)} · {paymentLabel(order.payment)}
          </p>
        </div>
        <div className="page-head-actions">
          {next.includes('canceled') && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setDialog('cancel')}>
              Cancelar pedido
            </button>
          )}
          {next.includes('preparing') && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => move('preparing')}>
              Começar separação
            </button>
          )}
          {next.includes('shipped') && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setDialog('ship')}>
              <Icon name="truck" size={17} strokeWidth={2} /> Marcar como enviado
            </button>
          )}
          {next.includes('delivered') && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => move('delivered')}>
              <Icon name="check" size={17} strokeWidth={2.4} /> Marcar como entregue
            </button>
          )}
        </div>
      </div>

      {order.status === 'pending' && (
        <div className="notice reveal" style={stagger(1)}>
          <Icon name="alert" size={18} />
          Aguardando o pagamento {order.payment.method === 'pix' ? 'do Pix' : 'no cartão'}. Os itens ficam reservados no estoque até lá.
        </div>
      )}

      {order.subscription && (
        <div className="notice reveal" style={stagger(1)}>
          <Icon name="repeat" size={18} />
          <span>
            Envio do mês {order.subscription.cycle} de uma assinatura, já cobrado no cartão.{' '}
            <Link viewTransition to={`/assinaturas/${order.subscription.id}`} className="link">
              Ver assinatura
            </Link>
          </span>
        </div>
      )}
      {order.items.some((i) => i.backorder) && (
        <div className="notice reveal" style={stagger(1)}>
          <Icon name="alert" size={18} />
          Este mês foi cobrado sem estoque para reservar. Reponha o produto antes de enviar.
        </div>
      )}

      <div className="edit-grid">
        <div>
          <section className="card reveal" style={stagger(1)}>
            <div className="card-head">
              <h2>Itens</h2>
              <span className="muted" style={{ fontSize: 13 }}>
                {order.itemsCount} {order.itemsCount === 1 ? 'unidade' : 'unidades'}
              </span>
            </div>
            <ul className="order-items">
              {order.items.map((item, i) => (
                <li key={item.variantId} style={stagger(i)}>
                  <span className="cell-product">
                    {item.image ? (
                      <img src={item.image} alt="" loading="lazy" />
                    ) : (
                      <span className="no-img">
                        <Icon name="tag" size={18} />
                      </span>
                    )}
                    <span>
                      <Link viewTransition to={`/produtos/${item.productId}`}>
                        <strong>{item.name}</strong>
                      </Link>
                      <small>{[item.variantLabel, item.sku].filter(Boolean).join(' · ') || 'Variação única'}</small>
                    </span>
                  </span>
                  <span className="num muted">
                    {item.quantity} × {formatBRL(item.unitPriceCents)}
                  </span>
                  <strong className="num">{formatBRL(item.totalCents)}</strong>
                </li>
              ))}
            </ul>
            <div className="payout num">
              <div>
                <span>Produtos</span>
                <span>{formatBRL(order.subtotalCents)}</span>
              </div>
              <div>
                <span>Frete</span>
                <span>{order.shippingCents ? formatBRL(order.shippingCents) : 'Grátis'}</span>
              </div>
              {order.discountCents > 0 && (
                <div>
                  <span>
                    Desconto
                    {order.couponCode && (
                      <>
                        {' '}
                        <Link viewTransition to={`/cupons?busca=${order.couponCode}`} className="coupon-tag">
                          {order.couponCode}
                        </Link>
                      </>
                    )}
                  </span>
                  <span>− {formatBRL(order.discountCents)}</span>
                </div>
              )}
              <div className="total">
                <span>Total</span>
                <span>{formatBRL(order.totalCents)}</span>
              </div>
            </div>
            <span className="card-note">
              Comissão Opta (2%): {formatBRL(order.platformFeeCents)}, retida pelo Asaas no repasse.
            </span>
          </section>

          <section className="card reveal" style={stagger(2)}>
            <div className="card-head">
              <h2>Histórico</h2>
            </div>
            <ol className="timeline">
              {[...order.events].reverse().map((e, i) => (
                <li key={`${e.status}-${e.at}`} data-status={e.status} data-current={i === 0 || undefined}>
                  <span className="timeline-dot" aria-hidden="true" />
                  <div>
                    <strong>{eventLabel[e.status]}</strong>
                    <small>
                      {dateTimeLabel(e.at)}
                      {e.user?.name ? ` · ${e.user.name}` : e.status === 'pending' ? ' · pela loja virtual' : ''}
                    </small>
                    {e.note && <p>{e.note}</p>}
                    {e.status === 'shipped' && order.shipping.trackingCode && i === 0 && (
                      <p>Rastreio {order.shipping.trackingCode}</p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div>
          <section className="card reveal" style={stagger(2)}>
            <div className="card-head">
              <h2>Cliente</h2>
            </div>
            <Link viewTransition to={`/clientes/${order.customer.id}`} className="person">
              <span className="avatar">{initials(order.customer.name)}</span>
              <span>
                <strong>{order.customer.name}</strong>
                <small>Ver ficha do cliente</small>
              </span>
            </Link>
            <ul className="facts">
              <li>
                <Icon name="mail" size={16} />
                <a className="link" href={`mailto:${order.customer.email}`}>
                  {order.customer.email}
                </a>
              </li>
              {order.customer.phone && (
                <li>
                  <Icon name="phone" size={16} />
                  <span>
                    {formatPhone(order.customer.phone)} ·{' '}
                    <a className="link" href={whatsappUrl(order.customer.phone)} target="_blank" rel="noreferrer">
                      WhatsApp
                    </a>
                  </span>
                </li>
              )}
              {order.customer.document && (
                <li>
                  <Icon name="ticket" size={16} />
                  <span>CPF {formatCpf(order.customer.document)}</span>
                </li>
              )}
            </ul>
          </section>

          {order.customerNote && (
            <section className="card card-quote reveal" style={stagger(3)}>
              <span className="kpi-label">Recado do cliente</span>
              <p>“{order.customerNote}”</p>
            </section>
          )}

          <section className="card reveal" style={stagger(3)}>
            <div className="card-head">
              <h2>Entrega</h2>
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
              {order.shipping.carrier && (
                <li>
                  <Icon name="truck" size={16} />
                  <span>
                    {order.shipping.carrier} {order.shipping.service}
                    {order.shipping.deadlineDays != null && ` · até ${order.shipping.deadlineDays} dias úteis`}
                  </span>
                </li>
              )}
            </ul>
            {order.shipping.trackingCode && <TrackingCode code={order.shipping.trackingCode} />}
          </section>

          <section className="card reveal" style={stagger(4)}>
            <div className="card-head">
              <h2>Pagamento</h2>
            </div>
            <ul className="facts">
              <li>
                <Icon name={order.payment.method === 'pix' ? 'money' : 'card'} size={16} />
                <span>{paymentLabel(order.payment)}</span>
              </li>
              <li>
                <Icon name={order.payment.paidAt ? 'check' : 'alert'} size={16} />
                <span>
                  {order.payment.paidAt
                    ? `Aprovado em ${dateTimeLabel(order.payment.paidAt)}`
                    : order.status === 'canceled'
                      ? 'Não foi pago'
                      : 'Aguardando pagamento'}
                </span>
              </li>
            </ul>
          </section>
        </div>
      </div>

      {dialog === 'ship' && next.includes('shipped') && <ShipDialog order={order} onClose={closeDialog} onDone={set} />}
      {dialog === 'cancel' && <CancelDialog order={order} onClose={closeDialog} onDone={set} />}
    </>
  )
}

function TrackingCode({ code }: { code: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      toast.info('Código de rastreio copiado')
    } catch {
      toast.error('Não foi possível copiar')
    }
  }
  return (
    <div className="tracking">
      <span>
        <small>Código de rastreio</small>
        <strong className="num">{code}</strong>
      </span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>
        Copiar
      </button>
    </div>
  )
}

function ShipDialog({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: (o: Order) => void }) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [code, setCode] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const res = await changeOrderStatus(order.id, { status: 'shipped', trackingCode: code.trim() || undefined })
      onDone(res)
      toast(`Pedido #${order.number} enviado`)
      sheet.close()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível marcar como enviado agora.')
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
        <span className="kpi-label">Pedido #{order.number}</span>
        <h2 id={`${id}-title`}>Marcar como enviado</h2>
        <p className="muted">
          {order.customer.name} · {order.shipping.carrier} {order.shipping.service}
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
          <label htmlFor={`${id}-code`}>Código de rastreio</label>
          <div className="input input-sm">
            <input
              id={`${id}-code`}
              autoFocus
              placeholder="Ex.: QB123456789BR"
              maxLength={40}
              autoCapitalize="characters"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          </div>
          <span className="field-hint">Opcional. Fica no pedido, para você e para quem comprou acompanharem.</span>
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            {saving ? 'Salvando…' : 'Confirmar envio'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

const cancelReasons = ['Cliente desistiu da compra', 'Sem estoque para enviar', 'Pagamento não confirmado', 'Pedido duplicado']

function CancelDialog({ order, onClose, onDone }: { order: Order; onClose: () => void; onDone: (o: Order) => void }) {
  const id = useId()
  const sheet = useSheet(onClose)
  const [reason, setReason] = useState(cancelReasons[0]!)
  const [other, setOther] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const paid = order.status !== 'pending'
  const note = reason === 'outro' ? other.trim() : reason

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!note) return setError('Conte o motivo do cancelamento.')
    setSaving(true)
    setError('')
    try {
      const res = await changeOrderStatus(order.id, { status: 'canceled', note })
      onDone(res)
      toast(`Pedido #${order.number} cancelado`)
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
        <span className="kpi-label">Pedido #{order.number}</span>
        <h2 id={`${id}-title`}>Cancelar pedido</h2>
        <p className="muted">
          {order.customer.name} · {formatBRL(order.totalCents)}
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
          <label htmlFor={`${id}-reason`}>Motivo</label>
          <div className="input input-sm select">
            <select id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)}>
              {cancelReasons.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="outro">Outro motivo</option>
            </select>
          </div>
        </div>
        {reason === 'outro' && (
          <div className="field">
            <label htmlFor={`${id}-other`}>Qual?</label>
            <div className="input input-sm">
              <input id={`${id}-other`} autoFocus maxLength={300} value={other} onChange={(e) => setOther(e.target.value)} />
            </div>
          </div>
        )}
        <div className="sheet-preview" data-invalid="">
          {paid
            ? `Os ${order.itemsCount} ${order.itemsCount === 1 ? 'item volta' : 'itens voltam'} para o estoque. O estorno de ${formatBRL(order.totalCents)} é feito no Asaas.`
            : `A reserva de ${order.itemsCount} ${order.itemsCount === 1 ? 'item' : 'itens'} é liberada no estoque. Nada foi cobrado.`}
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            {saving ? 'Cancelando…' : 'Cancelar pedido'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
