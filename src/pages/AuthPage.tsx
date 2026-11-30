import { useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { ErrorBanner } from '../components/ErrorBanner'
import { useAuth } from '../hooks/useAuth'
import { errorMessage, supabase } from '../lib/supabase'

/** Sign in / sign up. `?next=/join/CODE` returns there afterwards. */
export function AuthPage({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const { session } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (session) return <Navigate to={next} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (mode === 'sign-in') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { display_name: name.trim() },
            emailRedirectTo: new URL(import.meta.env.BASE_URL + next.replace(/^\//, ''), window.location.origin).href,
          },
        })
        if (error) throw error
        if (!data.session) setNotice('Check your email and tap the confirmation link, then sign in.')
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const otherMode = mode === 'sign-in' ? 'sign-up' : 'sign-in'
  const otherHref = `/${otherMode}${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`

  return (
    <main className="auth-page">
      <div className="auth-card">
        <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" width="64" height="64" className="auth-logo" />
        <h1>{mode === 'sign-in' ? 'Welcome back' : 'Create account'}</h1>
        <p className="muted">Shared lists that stay in sync.</p>
        <ErrorBanner message={error} />
        {notice && <div className="notice">{notice}</div>}
        <form onSubmit={submit} className="stack">
          {mode === 'sign-up' && (
            <label className="field">
              <span>Your name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={60} />
            </label>
          )}
          <label className="field">
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
              minLength={6}
              required
            />
          </label>
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
          </button>
        </form>
        <p className="muted small">
          {mode === 'sign-in' ? 'New here? ' : 'Already have an account? '}
          <Link to={otherHref}>{mode === 'sign-in' ? 'Create an account' : 'Sign in'}</Link>
        </p>
      </div>
    </main>
  )
}

/** Only allow in-app paths as redirect targets. */
function safeNext(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/'
}
