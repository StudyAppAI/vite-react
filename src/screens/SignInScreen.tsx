import { useState, type FormEvent } from 'react'
import { sendPasswordReset, signIn, useAuth } from '../auth.ts'
import { useOnline } from '../useOnline.ts'

interface Props {
  onBack: () => void
  onCreateAccount: () => void
}

// Sign in with email and password, or get a password reset email.
export default function SignInScreen({ onBack, onCreateAccount }: Props) {
  const online = useOnline()
  const { message } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) return
    setBusy(true)
    setError(null)
    try {
      await signIn(email, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const forgot = async () => {
    setError(null)
    setNotice(null)
    if (!email.trim()) {
      setError('Type your email above first, then tap “Forgot password?”.')
      return
    }
    try {
      await sendPasswordReset(email)
      setNotice(`If ${email.trim()} has an account, an email with a link to choose a new password is on its way.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t send the email. Try again.')
    }
  }

  return (
    <main className="screen account-gate">
      <button type="button" className="nav-button gate-back" onClick={onBack}>
        <span className="back-chevron" aria-hidden="true">
          ‹
        </span>
        Back
      </button>
      <img className="gate-icon" src="/icon.svg" alt="" width={72} height={72} />
      <h1>Sign in</h1>
      {message && (
        <p className="error-text" role="alert">
          {message}
        </p>
      )}

      <form className="gate-form" onSubmit={submit}>
        <label className="field-label" htmlFor="signin-email">
          Email
        </label>
        <input
          id="signin-email"
          className="text-input"
          type="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          autoCapitalize="none"
          placeholder="you@example.com"
        />
        <label className="field-label" htmlFor="signin-password">
          Password
        </label>
        <input
          id="signin-password"
          className="text-input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="success-text" role="status">
            {notice}
          </p>
        )}
        {!online && <p className="generate-note">You’re offline. Connect to the internet to sign in.</p>}
        <button type="submit" className="primary block" disabled={busy || !email.trim() || !password || !online}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <button type="button" className="text-action center-text" onClick={forgot} disabled={!online}>
          Forgot password?
        </button>
        <button type="button" className="text-action center-text" onClick={onCreateAccount}>
          New here? Create account
        </button>
      </form>
    </main>
  )
}
