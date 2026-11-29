import { useState, type FormEvent } from 'react'
import Header from '../components/Header.tsx'
import ComingSoonButton from '../components/ComingSoonButton.tsx'
import { addOwnerCredits, refreshAccount, signOut, useAuth } from '../auth.ts'

export default function AccountScreen() {
  const { name, session, account } = useAuth()
  const [amount, setAmount] = useState('')
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  const confirmSignOut = () => {
    if (window.confirm('Sign out? Your classes and files stay on this device for when you sign in again.')) {
      signOut()
    }
  }

  const add = async (e: FormEvent) => {
    e.preventDefault()
    setMessage(null)
    try {
      await addOwnerCredits(Number(amount))
      setMessage({ text: `Added ${amount} credits.`, error: false })
      setAmount('')
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Something went wrong.', error: true })
    }
  }

  return (
    <>
      <Header title="Account" />
      <div className="profile-card">
        <span className="avatar" aria-hidden="true">
          {name.trim()[0]?.toUpperCase() ?? '?'}
        </span>
        <span className="profile-text">
          <span className="profile-name">{name}</span>
          <span className="row-detail">{session?.user.email}</span>
        </span>
      </div>

      <h2 className="section-header">Credits</h2>
      <div className="action-card">
        <p className="credit-balance">
          {account ? account.credits.toFixed(1) : '—'} <span>credits</span>
        </p>
        <p className="row-detail">
          Generating content uses credits: 1 credit is 1¢ of AI usage. Studying never uses credits.
        </p>
        <button className="text-action left" onClick={() => refreshAccount()}>
          Refresh balance
        </button>
        {account?.isOwner && (
          <form className="owner-form" onSubmit={add}>
            <label className="field-label" htmlFor="owner-amount">
              Add credits to my account (owner only)
            </label>
            <div className="owner-row">
              <input
                id="owner-amount"
                className="text-input"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
                placeholder="e.g. 500"
              />
              <button type="submit" className="primary" disabled={!Number(amount)}>
                Add credits
              </button>
            </div>
          </form>
        )}
        {message && (
          <p className={`generate-note ${message.error ? 'error-text' : 'success-text'}`} role="status">
            {message.text}
          </p>
        )}
      </div>

      <div className="button-stack spaced">
        <ComingSoonButton label="Buy credits" className="block" />
        <ComingSoonButton label="Back up to cloud" className="block" />
        <ComingSoonButton label="App settings" className="block" />
        <button className="danger block" onClick={confirmSignOut}>
          Sign out
        </button>
      </div>
    </>
  )
}
