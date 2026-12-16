import { type FormEvent, useId, useState } from 'react'
import { Link } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { ApiError } from '../lib/api.ts'
import { parseBRL } from '../lib/money.ts'
import { stagger } from '../lib/motion.ts'
import {
  activatePayments,
  approveSandbox,
  type CompanyType,
  companyTypes,
  getPayments,
  type PaymentsInfo,
  refreshPayments,
  type StepStatus,
  stepLabel,
} from '../lib/settings.ts'
import { toast } from '../lib/toast.ts'
import { useLoad } from '../lib/useLoad.ts'

const steps: { key: keyof NonNullable<PaymentsInfo['account']>['status']; label: string }[] = [
  { key: 'commercialInfo', label: 'Dados da empresa' },
  { key: 'documentation', label: 'Documentos' },
  { key: 'bankAccountInfo', label: 'Conta bancária para saque' },
  { key: 'general', label: 'Aprovação final' },
]

const chip: Record<StepStatus, string> = {
  APPROVED: 'chip chip-solid',
  AWAITING_APPROVAL: 'chip chip-soft',
  PENDING: 'chip chip-dashed',
  REJECTED: 'chip chip-outline',
}

/** Limite do campo de nascimento (calculado ao abrir o painel, fora da renderização). */
const TODAY = new Date().toISOString().slice(0, 10)

const when = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Configurações → Pagamentos: conta de recebimento da loja no Asaas. */
export function PaymentsTab() {
  const { data, error, set } = useLoad('payments', getPayments, 'Não foi possível carregar os pagamentos.')

  if (error) {
    return (
      <div className="form-alert" role="alert">
        <Icon name="alert" size={18} />
        {error}
      </div>
    )
  }
  if (!data) {
    return (
      <div className="loading-block">
        <span className="spinner" aria-label="Carregando" />
      </div>
    )
  }
  if (!data.available) {
    return (
      <section className="card empty reveal" style={stagger(2)}>
        <span className="empty-icon">
          <Icon name="card" size={26} />
        </span>
        <h2>Pagamentos ainda não liberados</h2>
        <p>A Opta está terminando de configurar o recebimento pelo site. Assim que estiver pronto, a ativação aparece aqui.</p>
      </section>
    )
  }
  return data.account ? <AccountCard info={data} onChange={set} /> : <ActivateCard info={data} onChange={set} />
}

function ActivateCard({ info, onChange }: { info: PaymentsInfo; onChange: (p: PaymentsInfo) => void }) {
  const id = useId()
  const isCompany = info.documentType === 'cnpj'
  const [income, setIncome] = useState('')
  const [companyType, setCompanyType] = useState<CompanyType | ''>('')
  const [birthDate, setBirthDate] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const blocked = info.missing.length > 0

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    const cents = parseBRL(income)
    const e: Record<string, string> = {}
    if (!cents || cents < 100) e.incomeCents = 'Informe um valor aproximado.'
    if (isCompany && !companyType) e.companyType = 'Escolha o tipo de empresa.'
    if (!isCompany && !birthDate) e.birthDate = 'Informe a data de nascimento.'
    setErrors(e)
    setError('')
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      const res = await activatePayments({
        incomeCents: cents!,
        companyType: isCompany ? (companyType as CompanyType) : undefined,
        birthDate: isCompany ? undefined : birthDate,
      })
      onChange(res)
      toast('Conta de recebimento criada')
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields)
        setError(err.message)
      } else setError('Não foi possível ativar agora. Tente de novo.')
      setSaving(false)
    }
  }

  return (
    <div className="settings-grid">
      <section className="card reveal" style={stagger(2)}>
        <div className="card-head">
          <div>
            <h2>Receber pelo site</h2>
            <p>Pix e cartão direto na loja virtual.</p>
          </div>
        </div>
        <ol className="pay-steps">
          <li data-done={!blocked || undefined}>
            <strong>Dados da loja completos</strong>
            {blocked ? (
              <span>
                Falta: {info.missing.join(', ')}.{' '}
                <Link viewTransition to="/configuracoes" className="link">
                  Completar
                </Link>
              </span>
            ) : (
              <span>CNPJ ou CPF, contato e endereço já estão em Dados da loja.</span>
            )}
          </li>
          <li>
            <strong>Abrir a conta de recebimento</strong>
            <span>Uma conta no Asaas em nome da loja. As vendas caem nela e você saca para o seu banco.</span>
          </li>
          <li>
            <strong>Enviar os documentos</strong>
            <span>O Asaas manda um e-mail com o link para criar a senha e enviar os documentos.</span>
          </li>
          <li>
            <strong>Começar a vender</strong>
            <span>Com a conta aprovada, o botão de finalizar a compra é ligado na loja.</span>
          </li>
        </ol>
        <FeeNote />
      </section>

      <section className="card reveal" style={stagger(3)}>
        <div className="card-head">
          <div>
            <h2>Abrir a conta</h2>
            <p>O resto dos dados vem de Dados da loja.</p>
          </div>
        </div>
        <form className="form-stack" onSubmit={onSubmit} noValidate>
          {error && (
            <div className="form-alert" role="alert">
              <Icon name="alert" size={18} />
              {error}
            </div>
          )}
          <div className="field" data-invalid={errors.incomeCents ? '' : undefined}>
            <label htmlFor={`${id}-income`}>{isCompany ? 'Faturamento mensal' : 'Renda mensal'}</label>
            <div className="input input-sm">
              <span className="prefix">R$</span>
              <input
                id={`${id}-income`}
                inputMode="decimal"
                placeholder="5.000,00"
                value={income}
                disabled={blocked}
                onChange={(e) => {
                  setIncome(e.target.value.replace(/[^\d.,]/g, ''))
                  setErrors((x) => ({ ...x, incomeCents: '' }))
                }}
              />
            </div>
            {errors.incomeCents ? (
              <span className="field-error">{errors.incomeCents}</span>
            ) : (
              <span className="field-hint">Um valor aproximado. O Asaas pede para a análise da conta.</span>
            )}
          </div>
          {isCompany ? (
            <div className="field" data-invalid={errors.companyType ? '' : undefined}>
              <span className="field-label">Tipo de empresa</span>
              <Segmented
                label="Tipo de empresa"
                options={companyTypes}
                value={companyType as CompanyType}
                onChange={(v) => {
                  setCompanyType(v)
                  setErrors((x) => ({ ...x, companyType: '' }))
                }}
                scroll
              />
              {errors.companyType && <span className="field-error">{errors.companyType}</span>}
            </div>
          ) : (
            <div className="field" data-invalid={errors.birthDate ? '' : undefined}>
              <label htmlFor={`${id}-birth`}>Data de nascimento</label>
              <div className="input input-sm">
                <input
                  id={`${id}-birth`}
                  type="date"
                  value={birthDate}
                  disabled={blocked}
                  max={TODAY}
                  onChange={(e) => {
                    setBirthDate(e.target.value)
                    setErrors((x) => ({ ...x, birthDate: '' }))
                  }}
                />
              </div>
              {errors.birthDate ? (
                <span className="field-error">{errors.birthDate}</span>
              ) : (
                <span className="field-hint">De quem é dono(a) do CPF da loja.</span>
              )}
            </div>
          )}
          <div className="form-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving || blocked}>
              {saving ? 'Abrindo a conta…' : 'Ativar pagamentos'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function AccountCard({ info, onChange }: { info: PaymentsInfo; onChange: (p: PaymentsInfo) => void }) {
  const account = info.account!
  const [busy, setBusy] = useState<'' | 'refresh' | 'approve'>('')
  const [error, setError] = useState('')
  const rejected = steps.some((s) => account.status[s.key] === 'REJECTED')

  async function run(kind: 'refresh' | 'approve') {
    setBusy(kind)
    setError('')
    try {
      const res = kind === 'refresh' ? await refreshPayments() : await approveSandbox()
      onChange(res)
      toast(res.account?.ready ? 'Conta aprovada' : 'Situação atualizada')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível consultar o Asaas agora.')
    } finally {
      setBusy('')
    }
  }

  return (
    <section className="card reveal" style={stagger(2)}>
      <div className="card-head">
        <div>
          <h2>Conta de recebimento</h2>
          <p>
            {account.ready
              ? 'Aprovada. As vendas pelo site caem nesta conta no Asaas.'
              : rejected
                ? 'Algo foi recusado na análise. Entre no Asaas para ver o motivo e enviar de novo.'
                : `O Asaas mandou um e-mail para ${account.email ?? 'o e-mail da loja'} com o link para criar a senha e enviar os documentos. Não achou? Confira o spam.`}
          </p>
        </div>
        <span className={account.ready ? 'chip chip-solid' : 'chip chip-dashed'}>{account.ready ? 'Pronta para vender' : 'Em aprovação'}</span>
      </div>

      {error && (
        <div className="form-alert" role="alert">
          <Icon name="alert" size={18} />
          {error}
        </div>
      )}

      <ul className="pay-status">
        {steps.map((s) => (
          <li key={s.key}>
            <span>{s.label}</span>
            <span className={chip[account.status[s.key]]}>
              {account.status[s.key] === 'APPROVED' && <Icon name="check" size={12} strokeWidth={2.6} />}
              {stepLabel[account.status[s.key]]}
            </span>
          </li>
        ))}
      </ul>

      <div className="pay-foot">
        <span className="muted">{account.checkedAt ? `Conferido em ${when.format(new Date(account.checkedAt))}` : 'Ainda não conferido'}</span>
        {info.sandbox && !account.ready && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => void run('approve')}>
            {busy === 'approve' ? 'Aprovando…' : 'Aprovar agora (teste)'}
          </button>
        )}
        <a className="btn btn-ghost btn-sm" href={info.sandbox ? 'https://sandbox.asaas.com' : 'https://www.asaas.com'} target="_blank" rel="noreferrer">
          Abrir o Asaas
        </a>
        <button type="button" className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => void run('refresh')}>
          {busy === 'refresh' ? 'Conferindo…' : 'Atualizar situação'}
        </button>
      </div>
      <FeeNote />
    </section>
  )
}

/** O que sai de cada venda, com o caminho para a explicação completa na Ajuda. */
function FeeNote() {
  return (
    <p className="field-hint pay-fee">
      Em cada venda paga, a Opta fica com 2% do valor e o Asaas desconta a tarifa dele (Pix ou cartão). O restante fica na conta da loja.{' '}
      <Link to="/ajuda?aba=pagamentos">Entenda as taxas e o split</Link>
    </p>
  )
}
