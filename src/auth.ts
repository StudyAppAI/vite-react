// Accounts: email + password through Supabase. Creating an account needs an
// access code, which the server checks (/api/signup). Each account starts
// with 500 credits for Claude requests; the server keeps the balance.
import { useSyncExternalStore } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase.ts'
import { openDatabaseFor } from './db.ts'
import { readPendingFiles } from './extract.ts'

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'settingPassword' | 'unavailable'

export interface Account {
  name: string
  email: string
  credits: number
  isOwner: boolean
}

interface AuthState {
  status: AuthStatus
  session: Session | null
  account: Account | null
  message: string | null // shown on the sign-in screen, e.g. after a forced sign-out
}

let state: AuthState = {
  status: supabase ? 'loading' : 'unavailable',
  session: null,
  account: null,
  message: null,
}
const listeners = new Set<() => void>()

function update(changes: Partial<AuthState>) {
  state = { ...state, ...changes }
  listeners.forEach((l) => l())
}

export function useAuth() {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
  const meta = current.session?.user.user_metadata as { name?: unknown } | undefined
  const name = current.account?.name ?? (typeof meta?.name === 'string' ? meta.name : '')
  return { ...current, name }
}

export class AuthError extends Error {}

// The old access-code login (before accounts) is no longer used.
try {
  localStorage.removeItem('studyapp.token')
} catch {
  // storage blocked: nothing to remove
}

// ---------- Session ----------

function sessionChanged(session: Session | null) {
  if (!session) {
    update({ status: state.status === 'settingPassword' ? 'settingPassword' : 'signedOut', session: null, account: null })
    return
  }
  const changedUser = state.session?.user.id !== session.user.id
  if (changedUser) {
    openDatabaseFor(session.user.id) // each account has its own study data on this device
    readPendingFiles()
  }
  update({ status: state.status === 'settingPassword' ? 'settingPassword' : 'signedIn', session })
  if (changedUser) refreshAccount()
}

if (supabase) {
  supabase.auth.getSession().then(({ data }) => sessionChanged(data.session))
  supabase.auth.onAuthStateChange((event, session) => {
    // Opened from a "reset your password" email: ask for a new password.
    if (event === 'PASSWORD_RECOVERY') update({ status: 'settingPassword' })
    sessionChanged(session)
  })
}

// The current sign-in token for API requests (refreshed when needed).
export async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

// ---------- Account and credits ----------

export async function refreshAccount(): Promise<void> {
  const token = await getAccessToken()
  if (!token || !navigator.onLine) return
  try {
    const response = await fetch('/api/account', { headers: { authorization: `Bearer ${token}` } })
    const body = await response.json().catch(() => null)
    if (response.ok && body) {
      update({ account: body as Account })
    } else if (response.status === 403 && typeof body?.error === 'string') {
      // Not an account made with an access code, or the code was removed.
      await signOut(body.error)
    }
  } catch {
    // offline or server unreachable: keep what we have
  }
}

// Called after each Claude request with the balance the server reports.
export function setCredits(credits: number) {
  if (state.account && Number.isFinite(credits)) update({ account: { ...state.account, credits } })
}

export async function addOwnerCredits(amount: number): Promise<void> {
  const token = await getAccessToken()
  const response = await fetch('/api/account', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token ?? ''}` },
    body: JSON.stringify({ addCredits: amount }),
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new AuthError(body?.error ?? `Something went wrong (error ${response.status}).`)
  setCredits(Number(body.credits))
}

// ---------- Creating an account, signing in and out ----------

function needSupabase() {
  if (!supabase) throw new AuthError('Accounts aren’t set up on this site yet.')
  if (!navigator.onLine) throw new AuthError('You’re offline. Connect to the internet and try again.')
  return supabase
}

export async function createAccount(name: string, email: string, password: string, code: string) {
  const client = needSupabase()
  let response: Response
  try {
    response = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, email, password, code }),
    })
  } catch {
    throw new AuthError('Couldn’t reach the server. Check your connection and try again.')
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new AuthError(body?.error ?? `Something went wrong (error ${response.status}).`)
  await signIn(email, password, client)
}

export async function signIn(email: string, password: string, client = needSupabase()) {
  const { error } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
  if (error) {
    throw new AuthError(
      /invalid login credentials/i.test(error.message) ? 'That email and password don’t match an account.' : error.message,
    )
  }
  window.history.replaceState(null, '', '/') // open on Home
  update({ message: null })
}

// Signing out keeps the study data on this device for the next sign-in.
export async function signOut(message: string | null = null) {
  update({ message })
  if (supabase) await supabase.auth.signOut()
  else update({ status: 'signedOut', session: null, account: null })
}

export async function sendPasswordReset(email: string) {
  const client = needSupabase()
  const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: window.location.origin,
  })
  if (error) throw new AuthError(error.message)
}

export async function setNewPassword(password: string) {
  const client = needSupabase()
  const { error } = await client.auth.updateUser({ password })
  if (error) throw new AuthError(error.message)
  window.history.replaceState(null, '', '/')
  update({ status: state.session ? 'signedIn' : 'signedOut' })
}
