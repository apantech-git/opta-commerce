'use client';

import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import type { SocialProvider } from '@/lib/account';
import { Field } from './Field';

type Mode = 'login' | 'signup';
type Errors = Partial<Record<'name' | 'email' | 'password' | 'acceptTerms', string>>;

/** Mantém o `?loja=` do desenvolvimento nos links e chamadas (em produção a loja vem do endereço). */
export function withStore(path: string, slug: string) {
  if (process.env.NODE_ENV === 'production') return path;
  return `${path}${path.includes('?') ? '&' : '?'}loja=${encodeURIComponent(slug)}`;
}

const PROVIDER_NAME: Record<SocialProvider, string> = { google: 'Google', facebook: 'Facebook' };

/** Marca do provedor no botão (as diretrizes do Google e do Facebook pedem o logo deles). */
export function ProviderMark({ provider }: { provider: SocialProvider }) {
  if (provider === 'google') {
    return (
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.6 17.6 9.5 24 9.5Z" />
        <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.5 5.8c4.4-4 6.8-10 6.8-17.1Z" />
        <path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.8-6Z" />
        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48Z" />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#1877F2" />
      <path fill="#fff" d="M15.1 15.5 15.6 12.4h-3v-2c0-.9.4-1.7 1.8-1.7h1.4V6s-1.3-.2-2.5-.2c-2.5 0-4.2 1.5-4.2 4.3v2.3H6.4v3.1h2.7V24h3.4v-8.5h2.6Z" />
    </svg>
  );
}

/** Aceite dos termos e da política, com links que abrem em outra aba (o formulário não se perde). */
export function TermsCheck({ checked, onChange, error }: { checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  return (
    <div className="sp-terms">
      <label className="sp-check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-invalid={error ? true : undefined} aria-describedby={error ? 'terms-error' : undefined} />
        <span>
          Li e aceito os{' '}
          <a href="/termos" target="_blank" rel="noopener">
            Termos de uso
          </a>{' '}
          e a{' '}
          <a href="/privacidade" target="_blank" rel="noopener">
            Política de privacidade
          </a>{' '}
          da loja.
        </span>
      </label>
      {error && (
        <p id="terms-error" className="sp-field-error">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Entrar e criar conta, na mesma página. Google e Facebook aparecem quando a
 * plataforma tem as chaves; o cadastro por e-mail funciona sempre. Depois do
 * login o cliente volta para onde estava (a sacola continua no navegador).
 */
export function AuthView({
  slug,
  providers,
  next,
  initialMode,
  error,
  checkout,
  contact,
}: {
  slug: string;
  providers: SocialProvider[];
  next: string;
  initialMode: Mode;
  error: string | null;
  /** Veio da finalização da compra. */
  checkout: boolean;
  contact: { whatsapp: string | null; email: string | null };
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [form, setForm] = useState({ name: '', email: '', password: '', acceptTerms: false, marketingOptIn: false });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState(error ?? '');
  const [sending, setSending] = useState(false);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setFormError('');
  };

  function switchTo(m: Mode) {
    setMode(m);
    setErrors({});
    setFormError('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    const missing: Errors = {};
    if (mode === 'signup' && !form.name.trim()) missing.name = 'Informe seu nome.';
    if (!form.email.trim()) missing.email = 'Informe o e-mail.';
    if (!form.password) missing.password = 'Informe a senha.';
    else if (mode === 'signup' && form.password.length < 8) missing.password = 'Use pelo menos 8 caracteres.';
    if (mode === 'signup' && !form.acceptTerms) missing.acceptTerms = 'Para criar a conta, aceite os termos e a política de privacidade.';
    if (Object.keys(missing).length) {
      setErrors(missing);
      return;
    }

    setSending(true);
    setFormError('');
    try {
      const res = await fetch(withStore(mode === 'login' ? '/api/conta/entrar' : '/api/conta/cadastro', slug), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(mode === 'login' ? { email: form.email, password: form.password } : form),
      });
      if (res.ok) {
        // Navegação completa: o cabeçalho e as páginas passam a ver a sessão nova.
        window.location.assign(withStore(next, slug));
        return;
      }
      const body = (await res.json().catch(() => null)) as { message?: string; code?: string; fields?: Record<string, string> } | null;
      const fieldErrors: Errors = {};
      for (const [k, msg] of Object.entries(body?.fields ?? {})) {
        if (k === 'name' || k === 'email' || k === 'password' || k === 'acceptTerms') fieldErrors[k] = msg;
      }
      setErrors(fieldErrors);
      setFormError(
        res.status === 429
          ? 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.'
          : (body?.message ?? 'Não foi possível entrar agora. Tente de novo em instantes.'),
      );
    } catch {
      setFormError('Sem conexão com a loja. Confira sua internet e tente de novo.');
    } finally {
      setSending(false);
    }
  }

  const help = contact.whatsapp ? `https://wa.me/55${contact.whatsapp.replace(/\D/g, '')}` : contact.email ? `mailto:${contact.email}` : null;

  return (
    <div className="sp-auth">
      <header className="sp-auth-head">
        <h1>{mode === 'login' ? 'Entrar' : 'Criar conta'}</h1>
        <p>
          {checkout
            ? 'Para finalizar a compra, entre na sua conta ou crie uma. Os produtos continuam na sua sacola.'
            : mode === 'login'
              ? 'Acompanhe seus pedidos e compre mais rápido.'
              : 'Leva menos de um minuto. Seus dados ficam guardados para as próximas compras.'}
        </p>
      </header>

      <div className="sp-auth-tabs" role="tablist" aria-label="Entrar ou criar conta">
        <button type="button" role="tab" aria-selected={mode === 'login'} onClick={() => switchTo('login')}>
          Já tenho conta
        </button>
        <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => switchTo('signup')}>
          Criar conta
        </button>
      </div>

      {providers.length > 0 && (
        <>
          <div className="sp-social">
            {providers.map((p) => (
              <a key={p} className="sp-social-btn" href={withStore(`/api/conta/social/${p}?volta=${encodeURIComponent(next)}`, slug)}>
                <ProviderMark provider={p} />
                Continuar com {PROVIDER_NAME[p]}
              </a>
            ))}
            {mode === 'signup' && <p className="sp-field-hint">Com Google ou Facebook, você confirma os termos antes de a conta ser criada.</p>}
          </div>
          <p className="sp-divider">
            <span>ou com e-mail</span>
          </p>
        </>
      )}

      <form className="sp-auth-form" onSubmit={submit} noValidate>
        {mode === 'signup' && (
          <Field label="Nome" error={errors.name}>
            {(p) => <input {...p} autoComplete="name" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={120} />}
          </Field>
        )}
        <Field label="E-mail" error={errors.email}>
          {(p) => <input {...p} type="email" autoComplete="email" inputMode="email" value={form.email} onChange={(e) => set('email', e.target.value)} maxLength={160} />}
        </Field>
        <Field label="Senha" error={errors.password} hint={mode === 'signup' ? 'Pelo menos 8 caracteres.' : undefined}>
          {(p) => (
            <input
              {...p}
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={form.password}
              onChange={(e) => set('password', e.target.value)}
              maxLength={200}
            />
          )}
        </Field>

        {mode === 'signup' && (
          <>
            <TermsCheck checked={form.acceptTerms} onChange={(v) => set('acceptTerms', v)} error={errors.acceptTerms} />
            <label className="sp-check">
              <input type="checkbox" checked={form.marketingOptIn} onChange={(e) => set('marketingOptIn', e.target.checked)} />
              <span>Quero receber novidades e ofertas da loja por e-mail</span>
            </label>
          </>
        )}

        {formError && (
          <p className="sp-form-error" role="alert">
            {formError}
          </p>
        )}
        <button type="submit" className="sp-btn" disabled={sending}>
          {sending ? (mode === 'login' ? 'Entrando…' : 'Criando a conta…') : mode === 'login' ? 'Entrar' : 'Criar conta'}
        </button>
        {mode === 'login' && help && (
          <p className="sp-auth-help">
            Esqueceu a senha?{' '}
            <a href={help} target="_blank" rel="noopener noreferrer">
              Fale com a loja
            </a>
            {providers.length > 0 && ' ou entre com uma das opções acima'}.
          </p>
        )}
      </form>

      <Link href="/carrinho" className="sp-back sp-auth-cart">
        Voltar para a sacola
      </Link>
    </div>
  );
}

/**
 * Conta nova vinda do Google/Facebook: mostra quem é, pede o aceite dos
 * termos e só então cria a conta.
 */
export function SocialFinish({ slug, ticket, name, email, provider, next }: { slug: string; ticket: string; name: string; email: string; provider: SocialProvider; next: string }) {
  const [acceptTerms, setAccept] = useState(false);
  const [marketingOptIn, setMarketing] = useState(false);
  const [error, setError] = useState('');
  const [termsError, setTermsError] = useState('');
  const [sending, setSending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    if (!acceptTerms) {
      setTermsError('Para criar a conta, aceite os termos e a política de privacidade.');
      return;
    }
    setSending(true);
    setError('');
    try {
      const res = await fetch(withStore('/api/conta/concluir', slug), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticket, acceptTerms, marketingOptIn }),
      });
      if (res.ok) {
        window.location.assign(withStore(next, slug));
        return;
      }
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      setError(body?.message ?? 'Não foi possível criar a conta agora. Tente de novo.');
    } catch {
      setError('Sem conexão com a loja. Confira sua internet e tente de novo.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="sp-auth">
      <header className="sp-auth-head">
        <h1>Criar sua conta</h1>
        <p>Você entrou com o {PROVIDER_NAME[provider]}. Confira seus dados e aceite os termos para continuar.</p>
      </header>
      <form className="sp-auth-form" onSubmit={submit} noValidate>
        <div className="sp-auth-who">
          <ProviderMark provider={provider} />
          <span>
            <strong>{name}</strong>
            <span>{email}</span>
          </span>
        </div>
        <TermsCheck
          checked={acceptTerms}
          onChange={(v) => {
            setAccept(v);
            setTermsError('');
          }}
          error={termsError}
        />
        <label className="sp-check">
          <input type="checkbox" checked={marketingOptIn} onChange={(e) => setMarketing(e.target.checked)} />
          <span>Quero receber novidades e ofertas da loja por e-mail</span>
        </label>
        {error && (
          <p className="sp-form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="sp-btn" disabled={sending}>
          {sending ? 'Criando a conta…' : 'Criar conta e continuar'}
        </button>
      </form>
      <Link href={withStore(`/entrar?volta=${encodeURIComponent(next)}`, slug)} className="sp-back sp-auth-cart">
        Usar outra forma de entrar
      </Link>
    </div>
  );
}
