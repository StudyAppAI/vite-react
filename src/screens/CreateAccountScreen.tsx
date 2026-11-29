import { useState, type FormEvent } from 'react'
import { createAccount } from '../auth.ts'
import { useOnline } from '../useOnline.ts'

interface Props {
  onBack: () => void
  onSignIn: () => void
}

// Create account: name, email, password and the access code. The server
// checks the code before the account is made.
export default function CreateAccountScreen({ onBack, onSignIn }: Props) {
  const online = useOnline()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const ready = name.trim() && email.trim() && password.length >= 8 && code.trim()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      await createAccount(name.trim(), email.trim(), password, code.trim())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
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
      <h1>Create account</h1>
      <p className="subtitle">You need an access code to create an account. Capital and small letters both work.</p>

      <form className="gate-form" onSubmit={submit}>
        <label className="field-label" htmlFor="gate-name">
          Name
        </label>
        <input id="gate-name" className="text-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Your name" />

        <label className="field-label" htmlFor="gate-email">
          Email
        </label>
        <input
          id="gate-email"
          className="text-input"
          type="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          autoCapitalize="none"
          placeholder="you@example.com"
        />

        <label className="field-label" htmlFor="gate-password">
          Password
        </label>
        <input
          id="gate-password"
          className="text-input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          placeholder="At least 8 characters"
        />

        <label className="field-label" htmlFor="gate-code">
          Access code
        </label>
        <input
          id="gate-code"
          className="text-input"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="e.g. K7Q2-ALPHA"
        />

        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {!online && <p className="generate-note">You’re offline. Connect to the internet to create your account.</p>}
        <button type="submit" className="primary block" disabled={busy || !ready || !online}>
          {busy ? 'Creating account…' : 'Create account'}
        </button>
        <button type="button" className="text-action center-text" onClick={onSignIn}>
          Already have an account? Sign in
        </button>
      </form>
    </main>
  )
}
