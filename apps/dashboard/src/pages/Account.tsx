import { type FormEvent, useId, useState } from 'react'
import { Icon } from '../components/Icon.tsx'
import { ApiError } from '../lib/api.ts'
import { changePassword, roleLabel, updateName, useSession } from '../lib/auth.ts'
import { stagger } from '../lib/motion.ts'

/** Minha conta: nome e troca de senha. */
export function Account() {
  const session = useSession()
  if (!session) return null

  return (
    <>
      <div className="page-head reveal" style={stagger(0)}>
        <div>
          <h1>Minha conta</h1>
          <p>
            {session.store.name} · {roleLabel[session.role]}
          </p>
        </div>
      </div>
      <div className="account-grid">
        <ProfileCard name={session.user.name} email={session.user.email} />
        <PasswordCard />
      </div>
    </>
  )
}

type Status = 'idle' | 'saving' | 'saved'

function ProfileCard({ name, email }: { name: string; email: string }) {
  const id = useId()
  const [value, setValue] = useState(name)
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (value.trim().length < 2) return setError('Informe seu nome.')
    setStatus('saving')
    setError('')
    try {
      await updateName(value.trim())
      setStatus('saved')
    } catch (err) {
      setStatus('idle')
      setError(err instanceof ApiError ? (err.fields.name ?? err.message) : 'Não foi possível salvar agora.')
    }
  }

  return (
    <section className="card reveal" style={stagger(1)}>
      <div className="card-head">
        <div>
          <h2>Seus dados</h2>
          <p>Como você aparece para a equipe.</p>
        </div>
      </div>
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        <div className="field" data-invalid={error ? '' : undefined}>
          <label htmlFor={`${id}-name`}>Nome</label>
          <div className="input">
            <Icon name="users" size={18} />
            <input
              id={`${id}-name`}
              value={value}
              autoComplete="name"
              aria-invalid={!!error}
              onChange={(e) => {
                setValue(e.target.value)
                setStatus('idle')
                setError('')
              }}
            />
          </div>
          {error && <span className="field-error">{error}</span>}
        </div>
        <div className="field">
          <label htmlFor={`${id}-email`}>E-mail de acesso</label>
          <div className="input" data-readonly="">
            <Icon name="mail" size={18} />
            <input id={`${id}-email`} value={email} readOnly />
          </div>
          <span className="field-hint">Para trocar o e-mail, fale com o suporte da Apantech.</span>
        </div>
        <div className="form-actions">
          {status === 'saved' && (
            <span className="form-ok" role="status">
              <Icon name="check" size={16} strokeWidth={2.6} /> Salvo
            </span>
          )}
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={status === 'saving' || value.trim() === name}
          >
            {status === 'saving' ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </form>
    </section>
  )
}

type PwErrors = { current?: string; next?: string; confirm?: string; form?: string }

function PasswordCard() {
  const id = useId()
  const [show, setShow] = useState(false)
  const [status, setStatus] = useState<Status>('idle')
  const [errors, setErrors] = useState<PwErrors>({})

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const current = String(data.get('current') ?? '')
    const next = String(data.get('next') ?? '')
    const confirm = String(data.get('confirm') ?? '')

    const errs: PwErrors = {}
    if (!current) errs.current = 'Informe a senha atual.'
    if (next.length < 8) errs.next = 'A senha nova precisa de pelo menos 8 caracteres.'
    else if (next === current) errs.next = 'Escolha uma senha diferente da atual.'
    if (confirm !== next) errs.confirm = 'As senhas não conferem.'
    setErrors(errs)
    if (Object.keys(errs).length) return

    setStatus('saving')
    try {
      await changePassword(current, next)
      form.reset()
      setStatus('saved')
    } catch (err) {
      setStatus('idle')
      if (err instanceof ApiError) {
        setErrors({
          current: err.fields.currentPassword,
          next: err.fields.newPassword,
          form: err.fields.currentPassword || err.fields.newPassword ? undefined : err.message,
        })
      } else {
        setErrors({ form: 'Não foi possível trocar a senha agora. Tente de novo.' })
      }
    }
  }

  const field = (name: 'current' | 'next' | 'confirm', label: string, auto: string) => (
    <div className="field" data-invalid={errors[name] ? '' : undefined}>
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <div className="input">
        <Icon name="lock" size={18} />
        <input
          id={`${id}-${name}`}
          name={name}
          type={show ? 'text' : 'password'}
          autoComplete={auto}
          aria-invalid={!!errors[name]}
          onInput={() => {
            setStatus('idle')
            if (errors[name]) setErrors((x) => ({ ...x, [name]: undefined }))
          }}
        />
      </div>
      {errors[name] && <span className="field-error">{errors[name]}</span>}
    </div>
  )

  return (
    <section className="card reveal" style={stagger(2)}>
      <div className="card-head">
        <div>
          <h2>Trocar senha</h2>
          <p>Os outros aparelhos conectados saem da conta; este continua.</p>
        </div>
      </div>
      <form className="form-stack" onSubmit={onSubmit} noValidate>
        {errors.form && (
          <div className="form-alert" role="alert">
            <Icon name="alert" size={18} />
            {errors.form}
          </div>
        )}
        {field('current', 'Senha atual', 'current-password')}
        {field('next', 'Senha nova', 'new-password')}
        {field('confirm', 'Repita a senha nova', 'new-password')}
        <label className="check">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          <span className="check-box" aria-hidden="true">
            <Icon name="check" size={14} strokeWidth={2.6} />
          </span>
          Mostrar senhas
        </label>
        <div className="form-actions">
          {status === 'saved' && (
            <span className="form-ok" role="status">
              <Icon name="check" size={16} strokeWidth={2.6} /> Senha trocada
            </span>
          )}
          <button type="submit" className="btn btn-primary btn-sm" disabled={status === 'saving'}>
            {status === 'saving' ? 'Trocando…' : 'Trocar senha'}
          </button>
        </div>
      </form>
    </section>
  )
}
