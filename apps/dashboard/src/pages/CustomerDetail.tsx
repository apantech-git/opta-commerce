import { formatBRL } from '@opta/shared'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Icon, type IconName } from '../components/Icon.tsx'
import { initials } from '../lib/auth.ts'
import { stagger } from '../lib/motion.ts'
import {
  type Customer,
  dateLabel,
  formatCpf,
  formatPhone,
  formatZip,
  getCustomer,
  loginLabel,
  orderStatusChip,
  orderStatusLabel,
  paymentLabel,
  whatsappUrl,
  whenLabel,
} from '../lib/orders.ts'
import { useLoad } from '../lib/useLoad.ts'

export function CustomerDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [now] = useState(() => new Date())
  const { data: c, error } = useLoad<Customer>(id, () => getCustomer(id), 'Não foi possível carregar o cliente.')

  if (error) {
    return (
      <section className="card empty reveal">
        <span className="empty-icon">
          <Icon name="alert" size={26} />
        </span>
        <h2>Cliente não encontrado</h2>
        <p>{error}</p>
        <Link viewTransition to="/clientes" className="btn btn-ghost btn-sm">
          Voltar aos clientes
        </Link>
      </section>
    )
  }
  if (!c) {
    return (
      <div className="loading-block">
        <span className="spinner" aria-label="Carregando" />
      </div>
    )
  }


  const stats: { icon: IconName; label: string; value: string }[] = [
    { icon: 'bag', label: 'Compras', value: String(c.ordersCount) },
    { icon: 'money', label: 'Total gasto', value: formatBRL(c.totalSpentCents) },
    { icon: 'ticket', label: 'Ticket médio', value: c.ordersCount ? formatBRL(c.averageTicketCents) : '—' },
    { icon: 'eye', label: 'Último pedido', value: c.lastOrderAt ? whenLabel(c.lastOrderAt, now) : '—' },
  ]
  const a = c.address

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <Link viewTransition to="/clientes" className="link" style={{ fontSize: 14 }}>
            ← Clientes
          </Link>
          <h1>{c.name}</h1>
          <p>
            {c.firstOrderAt
              ? `Cliente desde ${dateLabel(c.firstOrderAt)}`
              : c.account
                ? `Conta criada em ${dateLabel(c.account.createdAt)}`
                : 'Cliente'}
            {c.city ? ` · ${c.city}` : ''}
          </p>
        </div>
        {c.phone && (
          <div className="page-head-actions">
            <a className="btn btn-ghost" href={whatsappUrl(c.phone)} target="_blank" rel="noreferrer">
              Conversar no WhatsApp <Icon name="arrow" size={16} strokeWidth={2} className="i-arrow" />
            </a>
          </div>
        )}
      </div>

      <div className="grid grid-kpi" style={{ marginBottom: 18 }}>
        {stats.map((s, i) => (
          <div key={s.label} className="card kpi reveal" style={stagger(i + 1)}>
            <span className="kpi-icon">
              <Icon name={s.icon} />
            </span>
            <div className="kpi-body">
              <span className="kpi-label">{s.label}</span>
              <div className="kpi-value">
                <strong className="num">{s.value}</strong>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="edit-grid">
        <div>
          <section className="card reveal" style={stagger(5)}>
            <div className="card-head">
              <h2>Pedidos</h2>
              <span className="muted" style={{ fontSize: 13 }}>
                Compras contam só pedidos pagos e não cancelados.
              </span>
            </div>
            {c.orders.length === 0 ? (
              <p className="muted">Nenhum pedido.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Pedido</th>
                      <th>Itens</th>
                      <th>Pagamento</th>
                      <th>Status</th>
                      <th className="right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.orders.map((o, i) => (
                      <tr
                        key={o.id}
                        className="clickable"
                        style={stagger(i)}
                        onClick={() => navigate(`/pedidos/${o.id}`, { viewTransition: true })}
                      >
                        <td>
                          <span className="cell-person">
                            <Link viewTransition to={`/pedidos/${o.id}`} onClick={(e) => e.stopPropagation()}>
                              <strong className="num">#{o.number}</strong>
                            </Link>
                            <small>{whenLabel(o.placedAt, now)}</small>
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
            )}
          </section>
        </div>

        <div>
          <section className="card reveal" style={stagger(6)}>
            <div className="card-head">
              <h2>Contato</h2>
            </div>
            <div className="person">
              <span className="avatar">{initials(c.name)}</span>
              <span>
                <strong>{c.name}</strong>
                <small>{c.marketingOptIn ? 'Aceita receber novidades' : 'Não quer receber novidades'}</small>
              </span>
            </div>
            <ul className="facts">
              <li>
                <Icon name="mail" size={16} />
                <a className="link" href={`mailto:${c.email}`}>
                  {c.email}
                </a>
              </li>
              {c.phone && (
                <li>
                  <Icon name="phone" size={16} />
                  <span>{formatPhone(c.phone)}</span>
                </li>
              )}
              {c.document && (
                <li>
                  <Icon name="ticket" size={16} />
                  <span>CPF {formatCpf(c.document)}</span>
                </li>
              )}
            </ul>
          </section>

          <section className="card reveal" style={stagger(7)}>
            <div className="card-head">
              <h2>Conta na loja</h2>
            </div>
            {c.account ? (
              <ul className="facts">
                <li>
                  <Icon name="lock" size={16} />
                  <span>Entra com {c.account.providers.map((p) => loginLabel[p]).join(' e ')}</span>
                </li>
                <li>
                  <Icon name="users" size={16} />
                  <span>Conta criada em {dateLabel(c.account.createdAt)}</span>
                </li>
                {c.account.termsAcceptedAt && (
                  <li>
                    <Icon name="check" size={16} />
                    <span>Aceitou os termos e a política de privacidade em {dateLabel(c.account.termsAcceptedAt)}</span>
                  </li>
                )}
                {c.account.lastLoginAt && (
                  <li>
                    <Icon name="history" size={16} />
                    <span>Último acesso {whenLabel(c.account.lastLoginAt, now)}</span>
                  </li>
                )}
              </ul>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: 14 }}>
                Comprou sem criar conta na loja.
              </p>
            )}
          </section>

          {a && (
            <section className="card reveal" style={stagger(8)}>
              <div className="card-head">
                <h2>Endereço</h2>
                <span className="muted" style={{ fontSize: 13 }}>
                  do último pedido
                </span>
              </div>
              <ul className="facts">
                <li>
                  <Icon name="pin" size={16} />
                  <span>
                    {a.street}, {a.number}
                    {a.complement ? ` · ${a.complement}` : ''}
                    <br />
                    {a.district} · {a.city}/{a.state}
                    <br />
                    CEP {formatZip(a.zip)}
                  </span>
                </li>
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  )
}
