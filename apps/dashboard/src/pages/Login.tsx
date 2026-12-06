import { type FormEvent, useId, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Icon } from '../components/Icon.tsx'
import { LoginError, login } from '../lib/auth.ts'
import { stagger } from '../lib/motion.ts'
import { useTheme } from '../lib/theme.ts'
import '../styles/login.css'

type Errors = { email?: string; password?: string; form?: string }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function Login() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // Só caminhos internos, para o parâmetro não virar redirecionamento para fora.
  const back = params.get('volta')
  const target = back?.startsWith('/') && !back.startsWith('//') ? back : '/'
  const { theme, toggle } = useTheme()
  const ids = { email: useId(), password: useId(), form: useId() }
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [status, setStatus] = useState<'idle' | 'loading' | 'done'>('idle')
  const [shake, setShake] = useState(0)
  const [forgot, setForgot] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (status !== 'idle') return
    const data = new FormData(e.currentTarget)
    const email = String(data.get('email') ?? '').trim()
    const password = String(data.get('password') ?? '')
    const remember = data.get('remember') === 'on'

    const next: Errors = {}
    if (!email) next.email = 'Informe seu e-mail.'
    else if (!EMAIL_RE.test(email)) next.email = 'Esse e-mail não parece válido.'
    if (!password) next.password = 'Informe sua senha.'
    setErrors(next)
    if (next.email || next.password) {
      setShake((n) => n + 1)
      ;(next.email ? emailRef : passwordRef).current?.focus()
      return
    }

    setStatus('loading')
    try {
      await login(email, password, remember)
      setStatus('done')
      setTimeout(() => navigate(target, { replace: true }), 550)
    } catch (err) {
      setStatus('idle')
      setShake((n) => n + 1)
      setErrors({
        form:
          err instanceof LoginError
            ? err.message
            : 'Não foi possível entrar agora. Verifique sua conexão e tente de novo.',
      })
      passwordRef.current?.select()
    }
  }

  return (
    <div className="login">
      <button
        type="button"
        className="icon-btn theme-btn login-theme"
        aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
        onClick={toggle}
      >
        <Icon name="sun" className="sun" />
        <Icon name="moon" className="moon" />
      </button>

      <section className="login-pane">
        <div className="login-inner">
          <div className="brand reveal" style={stagger(0)}>
            <span className="brand-mark">
              <Icon name="logo" size={18} strokeWidth={2.4} />
            </span>
            <span className="brand-name">
              <strong>Opta</strong>
              <span>Commerce</span>
            </span>
          </div>

          <div className="login-head reveal" style={stagger(1)}>
            <h1>Entrar no painel</h1>
            <p>Acompanhe pedidos, produtos e o repasse da sua loja.</p>
          </div>

          {/* Duas classes iguais que se alternam fazem a animação de "tremida" recomeçar a cada erro. */}
          <form
            className={`login-form${shake ? (shake % 2 ? ' shake-a' : ' shake-b') : ''}`}
            onSubmit={onSubmit}
            noValidate
            aria-describedby={errors.form ? ids.form : undefined}
          >
            {errors.form && (
              <div className="form-alert" id={ids.form} role="alert">
                <Icon name="alert" size={18} />
                {errors.form}
              </div>
            )}

            <div className="field reveal" style={stagger(2)} data-invalid={errors.email ? '' : undefined}>
              <label htmlFor={ids.email}>E-mail</label>
              <div className="input">
                <Icon name="mail" size={18} />
                <input
                  ref={emailRef}
                  id={ids.email}
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  placeholder="voce@sualoja.com.br"
                  aria-invalid={!!errors.email}
                  aria-describedby={errors.email ? `${ids.email}-err` : undefined}
                  onInput={() => errors.email && setErrors((x) => ({ ...x, email: undefined }))}
                  disabled={status !== 'idle'}
                  autoFocus
                />
              </div>
              {errors.email && (
                <span className="field-error" id={`${ids.email}-err`}>
                  {errors.email}
                </span>
              )}
            </div>

            <div
              className="field reveal"
              style={stagger(3)}
              data-invalid={errors.password ? '' : undefined}
            >
              <div className="field-label-row">
                <label htmlFor={ids.password}>Senha</label>
                {/* TODO (semana 4): recuperação de senha por e-mail */}
                <button
                  type="button"
                  className="link link-btn"
                  aria-expanded={forgot}
                  onClick={() => setForgot((v) => !v)}
                >
                  Esqueci minha senha
                </button>
              </div>
              <div className="input">
                <Icon name="lock" size={18} />
                <input
                  ref={passwordRef}
                  id={ids.password}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Sua senha"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? `${ids.password}-err` : undefined}
                  onInput={() => errors.password && setErrors((x) => ({ ...x, password: undefined }))}
                  disabled={status !== 'idle'}
                />
                <button
                  type="button"
                  className="peek"
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  <Icon name="eye" size={18} className="peek-show" />
                  <Icon name="eyeOff" size={18} className="peek-hide" />
                </button>
              </div>
              {errors.password && (
                <span className="field-error" id={`${ids.password}-err`}>
                  {errors.password}
                </span>
              )}
              <div className="collapse" data-open={forgot || undefined}>
                <div>
                  <p className="forgot-note">
                    A troca de senha por e-mail chega em breve. Por enquanto, peça um novo acesso ao
                    suporte da Apantech.
                  </p>
                </div>
              </div>
            </div>

            <label className="check reveal" style={stagger(4)}>
              <input type="checkbox" name="remember" defaultChecked />
              <span className="check-box" aria-hidden="true">
                <Icon name="check" size={14} strokeWidth={2.6} />
              </span>
              Manter conectado neste aparelho
            </label>

            <button
              type="submit"
              className="btn btn-primary login-submit reveal"
              style={stagger(5)}
              data-status={status}
              aria-busy={status === 'loading'}
            >
              <span className="submit-label">
                Entrar <Icon name="arrowRight" size={17} strokeWidth={2.2} className="i-go" />
              </span>
              <span className="submit-spinner" aria-hidden="true" />
              <span className="submit-done" aria-hidden="true">
                <Icon name="check" size={20} strokeWidth={2.6} />
              </span>
              <span className="sr-only" aria-live="polite">
                {status === 'loading' ? 'Entrando…' : status === 'done' ? 'Pronto, entrando no painel' : ''}
              </span>
            </button>
          </form>

          <p className="login-foot reveal" style={stagger(6)}>
            Problemas para entrar? Fale com o suporte da Apantech.
          </p>
        </div>
      </section>

      <aside className="login-art" aria-hidden="true">
        <div className="art-copy">
          <span className="art-kicker">Opta Commerce</span>
          <p className="art-title">Sua loja, do pedido pago à etiqueta impressa.</p>
          <p className="art-sub">Gratuito para o lojista. Só 2% por venda, retidos no repasse.</p>
        </div>

        <div className="art-stage">
          <div className="float-card fc-1">
            <span className="fc-label">Novo pedido</span>
            <strong className="num">#1048 · R$ 189,90</strong>
            <span className="chip chip-solid">Pago no Pix</span>
          </div>
          <div className="float-card fc-2">
            <span className="fc-label">Vendas do mês</span>
            <strong className="num">R$ 18.610,00</strong>
            <span className="fc-bars">
              {[38, 52, 44, 70, 61, 84, 76, 92].map((h, i) => (
                <i key={i} style={stagger(i, { '--h': `${h}%` })} />
              ))}
            </span>
          </div>
          <div className="float-card fc-3">
            <span className="fc-label">Para enviar hoje</span>
            <strong className="num">7 pedidos</strong>
            <span className="meter">
              <i style={stagger(0, { '--w': '42%' })} />
            </span>
          </div>
        </div>
      </aside>
    </div>
  )
}
