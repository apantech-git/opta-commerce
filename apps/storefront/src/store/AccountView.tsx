'use client';

import { formatBRL } from '@opta/shared';
import Link from 'next/link';
import { useRef, useState } from 'react';
import type { AccountOrder, AccountSubscription, Profile } from '@/lib/account';
import { withStore } from './AuthView';

const STATUS: Record<AccountOrder['status'], { label: string; tone: 'wait' | 'ok' | 'off' }> = {
  pending: { label: 'Falta pagar', tone: 'wait' },
  paid: { label: 'Pago', tone: 'ok' },
  preparing: { label: 'Em separação', tone: 'ok' },
  shipped: { label: 'Enviado', tone: 'ok' },
  delivered: { label: 'Entregue', tone: 'ok' },
  canceled: { label: 'Cancelado', tone: 'off' },
};

const LOGIN_NAME = { email: 'E-mail e senha', google: 'Google', facebook: 'Facebook' } as const;

const date = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' });

const maskPhone = (d: string) =>
  d.length === 11 ? d.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3') : d.length === 10 ? d.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3') : d;

const SUB_STATUS: Record<AccountSubscription['status'], { label: string; tone: 'wait' | 'ok' | 'off' }> = {
  active: { label: 'Ativa', tone: 'ok' },
  past_due: { label: 'Cartão recusado', tone: 'wait' },
  canceled: { label: 'Cancelada', tone: 'off' },
};

/** "18/01/2027" a partir de AAAA-MM-DD. */
const day = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

/** Minha conta: dados guardados, assinaturas, pedidos feitos com a conta, sair e excluir (LGPD). */
export function AccountView({
  slug,
  account,
  orders,
  subscriptions: initialSubs,
  chats,
}: {
  slug: string;
  account: Profile;
  orders: AccountOrder[];
  subscriptions: AccountSubscription[];
  chats: { total: number; unread: number };
}) {
  const [subs, setSubs] = useState(initialSubs);
  const [canceling, setCanceling] = useState<AccountSubscription | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const activeSubs = subs.filter((x) => x.status !== 'canceled').length;

  function askCancel(sub: AccountSubscription) {
    setCanceling(sub);
    setCancelError('');
    cancelDialog.current?.showModal();
  }

  async function confirmCancel() {
    if (!canceling) return;
    setCancelBusy(true);
    setCancelError('');
    try {
      const res = await fetch(withStore(`/api/assinaturas/${canceling.id}/cancelar`, slug), { method: 'POST' });
      const body = (await res.json().catch(() => null)) as (AccountSubscription & { message?: string }) | null;
      if (!res.ok || !body?.id) throw new Error(body?.message ?? 'Não foi possível cancelar agora. Tente de novo ou fale com a loja.');
      setSubs((list) => list.map((x) => (x.id === body.id ? body : x)));
      cancelDialog.current?.close();
    } catch (err) {
      setCancelError((err as Error).message);
    } finally {
      setCancelBusy(false);
    }
  }
  const [busy, setBusy] = useState<'' | 'out' | 'delete'>('');
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const first = account.name.split(/\s+/)[0];
  const a = account.address;

  async function post(path: string, kind: 'out' | 'delete') {
    setBusy(kind);
    setError('');
    try {
      const res = await fetch(withStore(path, slug), { method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      // A sacola fica no navegador e continua lá depois de sair.
      window.location.assign(withStore('/', slug));
    } catch {
      setBusy('');
      setError(kind === 'out' ? 'Não foi possível sair agora. Tente de novo.' : 'Não foi possível excluir a conta agora. Tente de novo ou fale com a loja.');
    }
  }

  return (
    <div className="sp-account">
      <header className="sp-page-head">
        <h1>Olá, {first}</h1>
        <button type="button" className="sp-back sp-link-btn" onClick={() => post('/api/conta/sair', 'out')} disabled={!!busy}>
          {busy === 'out' ? 'Saindo…' : 'Sair da conta'}
        </button>
      </header>
      {error && (
        <p className="sp-form-error" role="alert">
          {error}
        </p>
      )}

      <div className="sp-account-grid">
        <div className="sp-account-main">
        {subs.length > 0 && (
          <section className="sp-account-block" aria-labelledby="acc-subs">
            <h2 id="acc-subs">Suas assinaturas</h2>
            <ul className="sp-account-subs">
              {subs.map((x) => (
                <li key={x.id}>
                  <span className="sp-account-order-main">
                    <strong>{x.product.name}</strong>
                    <span>
                      {formatBRL(x.totalCents)} por mês
                      {x.product.variantLabel ? `, ${x.product.variantLabel}` : ''}
                      {x.card.last4 ? `, cartão final ${x.card.last4}` : ''}
                    </span>
                    <span>
                      {x.status === 'canceled'
                        ? `Cancelada${x.canceledAt ? ` em ${date(x.canceledAt)}` : ''}. ${x.cyclesPaid} ${x.cyclesPaid === 1 ? 'mês pago' : 'meses pagos'}.`
                        : x.status === 'past_due'
                          ? 'A última cobrança foi recusada. O cartão será cobrado de novo nos próximos dias.'
                          : x.nextChargeDate
                            ? `Próxima cobrança em ${day(x.nextChargeDate)}. ${x.cyclesPaid} ${x.cyclesPaid === 1 ? 'mês pago' : 'meses pagos'}.`
                            : `${x.cyclesPaid} ${x.cyclesPaid === 1 ? 'mês pago' : 'meses pagos'}.`}
                    </span>
                  </span>
                  <span className={`sp-account-status is-${SUB_STATUS[x.status].tone}`}>{SUB_STATUS[x.status].label}</span>
                  {x.status !== 'canceled' && (
                    <button type="button" className="sp-link-btn sp-account-open" onClick={() => askCancel(x)}>
                      Cancelar assinatura
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p className="sp-field-hint">Cada mês pago aparece como um pedido em Seus pedidos, com o andamento do envio.</p>
          </section>
        )}

        <section className="sp-account-block" aria-labelledby="acc-orders">
          <h2 id="acc-orders">Seus pedidos</h2>
          {orders.length ? (
            <ul className="sp-account-orders">
              {orders.map((o) => (
                <li key={o.id}>
                  <span className="sp-account-order-main">
                    <strong>Pedido #{o.number}</strong>
                    <span>
                      {date(o.placedAt)}, {o.itemsCount} {o.itemsCount === 1 ? 'item' : 'itens'}
                    </span>
                  </span>
                  <span className={`sp-account-status is-${STATUS[o.status].tone}`}>{STATUS[o.status].label}</span>
                  <span className="sp-account-total">{formatBRL(o.totalCents)}</span>
                  {o.token && (
                    <Link href={withStore(`/pedido/${o.id}?t=${encodeURIComponent(o.token)}`, slug)} className="sp-account-open" aria-label={`Ver pedido #${o.number}`}>
                      Ver pedido
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <div className="sp-account-none">
              <p>Você ainda não fez pedidos com esta conta.</p>
              <Link href="/produtos" className="sp-btn">
                Ver produtos
              </Link>
            </div>
          )}
        </section>
        </div>

        <aside className="sp-account-block sp-account-data" aria-labelledby="acc-data">
          <Link href={withStore('/mensagens', slug)} className="sp-account-chat" data-unread={chats.unread > 0 || undefined}>
            <strong>Fale com a loja</strong>
            <span>
              {chats.unread > 0
                ? chats.unread === 1
                  ? 'A loja respondeu uma conversa'
                  : `A loja respondeu ${chats.unread} conversas`
                : chats.total > 0
                  ? `${chats.total} ${chats.total === 1 ? 'conversa' : 'conversas'}`
                  : 'Dúvidas, ajuda ou sugestões'}
            </span>
          </Link>
          <h2 id="acc-data">Seus dados</h2>
          <dl>
            <div>
              <dt>Nome</dt>
              <dd>{account.name}</dd>
            </div>
            <div>
              <dt>E-mail</dt>
              <dd>{account.email}</dd>
            </div>
            {account.phone && (
              <div>
                <dt>Celular</dt>
                <dd>{maskPhone(account.phone)}</dd>
              </div>
            )}
            {a && (
              <div>
                <dt>Endereço da última compra</dt>
                <dd>
                  {a.street}, {a.number}
                  {a.complement ? `, ${a.complement}` : ''}
                  <br />
                  {a.district}, {a.city} - {a.state}
                </dd>
              </div>
            )}
            <div>
              <dt>Entra com</dt>
              <dd>{account.providers.map((p) => LOGIN_NAME[p]).join(', ')}</dd>
            </div>
          </dl>
          <p className="sp-field-hint">Celular, CPF e endereço são atualizados a cada compra.</p>
          <p className="sp-account-legal">
            <Link href="/privacidade">Política de privacidade</Link>
            <Link href="/termos">Termos de uso</Link>
          </p>
          <button type="button" className="sp-link-btn sp-account-delete" onClick={() => dialog.current?.showModal()} disabled={!!busy}>
            Excluir minha conta
          </button>
        </aside>
      </div>

      <dialog ref={dialog} className="sp-dialog" aria-labelledby="del-title">
        <h2 id="del-title">Excluir sua conta?</h2>
        <p>
          Você deixa de entrar nesta loja com {account.email} e seus dados de login são apagados. Os pedidos já feitos continuam com a loja,
          que precisa guardá-los por obrigação fiscal.
        </p>
        {activeSubs > 0 && <p className="sp-form-error">Antes, cancele suas assinaturas ativas, para que nenhuma cobrança continue.</p>}
        <div className="sp-dialog-actions">
          <button type="button" className="sp-link-btn" onClick={() => dialog.current?.close()}>
            Manter a conta
          </button>
          <button type="button" className="sp-btn sp-btn-danger" onClick={() => post('/api/conta/excluir', 'delete')} disabled={!!busy || activeSubs > 0}>
            {busy === 'delete' ? 'Excluindo…' : 'Excluir conta'}
          </button>
        </div>
      </dialog>

      <dialog ref={cancelDialog} className="sp-dialog" aria-labelledby="sub-cancel-title" onClose={() => setCanceling(null)}>
        <h2 id="sub-cancel-title">Cancelar a assinatura?</h2>
        <p>
          {canceling ? `${canceling.product.name}: ` : ''}o cancelamento vale agora e nenhuma nova mensalidade será cobrada. Se você já pagou este mês, o envio
          dele continua normalmente.
        </p>
        {cancelError && (
          <p className="sp-form-error" role="alert">
            {cancelError}
          </p>
        )}
        <div className="sp-dialog-actions">
          <button type="button" className="sp-link-btn" onClick={() => cancelDialog.current?.close()}>
            Manter a assinatura
          </button>
          <button type="button" className="sp-btn sp-btn-danger" onClick={confirmCancel} disabled={cancelBusy}>
            {cancelBusy ? 'Cancelando…' : 'Cancelar assinatura'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
