import { useState, type FormEvent } from 'react'
import { setNewPassword, signOut } from '../auth.ts'

// Opened from the "reset your password" email.
export default function SetPasswordScreen() {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) return setError('Use a password of at least 8 characters.')
    if (password !== again) return setError('The two passwords don’t match.')
    setBusy(true)
    setError(null)
    try {
      await setNewPassword(password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="screen account-gate">
      <img className="gate-icon" src="/icon.svg" alt="" width={72} height={72} />
      <h1>Choose a new password</h1>
      <form className="gate-form" onSubmit={submit}>
        <label className="field-label" htmlFor="new-password">
          New password
        </label>
        <input id="new-password" className="text-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="At least 8 characters" />
        <label className="field-label" htmlFor="new-password-again">
          New password again
        </label>
        <input id="new-password-again" className="text-input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary block" disabled={busy}>
          {busy ? 'Saving…' : 'Save new password'}
        </button>
        <button type="button" className="text-action center-text" onClick={() => signOut()}>
          Cancel and sign out
        </button>
      </form>
    </main>
  )
}
