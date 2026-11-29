// POST /api/signup  { name, email, password, code }  →  { ok: true }
// Creates an account, only with a valid access code. The account is created
// already confirmed (no confirmation email), with 500 credits.
import { ConfigError, allowedCodes, json, normalizeCode, supabaseAdmin } from './_lib/auth.js'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function POST(request: Request): Promise<Response> {
  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return json({ error: 'The request was not valid.' }, 400)
  }

  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const code = typeof body.code === 'string' ? normalizeCode(body.code) : ''

  if (!name) return json({ error: 'Enter your name.' }, 400)
  if (name.length > 60) return json({ error: 'Use a name of 60 characters or fewer.' }, 400)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Enter a valid email address.' }, 400)
  if (password.length < 8) return json({ error: 'Use a password of at least 8 characters.' }, 400)
  if (!code) return json({ error: 'Enter your access code.' }, 400)

  try {
    const codes = allowedCodes()
    if (codes.size === 0) {
      throw new ConfigError('APP_ACCESS_CODES is not set, or has no codes in it. Add it in Vercel and redeploy.')
    }
    if (!codes.has(code)) {
      await wait(600) // slows down guessing
      return json({ error: 'That access code isn’t valid. Check it and try again.' }, 401)
    }

    const db = supabaseAdmin()
    const { data, error } = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
    })
    if (error || !data.user) {
      if (error && (error.status === 422 || /already|registered|exists/i.test(error.message))) {
        return json({ error: 'An account with this email already exists. Sign in instead.' }, 409)
      }
      return json({ error: `Couldn’t create the account: ${error?.message ?? 'unknown error'}` }, 400)
    }

    const { error: profileError } = await db
      .from('profiles')
      .insert({ id: data.user.id, email, name, access_code: code })
    if (profileError) {
      await db.auth.admin.deleteUser(data.user.id) // don't leave a half-made account
      throw new ConfigError(`Couldn’t save the account (${profileError.message}). Has supabase/schema.sql been run?`)
    }
    return json({ ok: true })
  } catch (e) {
    if (e instanceof ConfigError) return json({ error: `Server setup problem: ${e.message}` }, 500)
    throw e
  }
}
