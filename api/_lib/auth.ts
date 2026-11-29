// Accounts, access codes and credits, for the API functions. Files in folders
// starting with "_" are not turned into API routes by Vercel.
//
// Vercel environment variables used here:
//   APP_ACCESS_CODES   code:name pairs, e.g. K7Q2-ALPHA:Tyler,M9X4-BETA:Sam
//   VITE_SUPABASE_URL  the Supabase project URL
//   SUPABASE_SECRET_KEY  the Supabase secret (service role) key; server only
//   OWNER_EMAIL        the one account that may add credits to itself

import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export class ConfigError extends Error {}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}

// ---------- Access codes ----------

// Makes two ways of writing the same code compare equal: ignores capitals,
// spaces, quotes, invisible characters, and the long dashes iPhones type in
// place of "-".
export function normalizeCode(code: string): string {
  return code
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/["'\u2018\u2019\u201C\u201D\s]/g, '')
    .toUpperCase()
}

// The codes that are currently allowed. Pairs can be separated by commas,
// semicolons or new lines.
export function allowedCodes(): Set<string> {
  const codes = new Set<string>()
  for (const pair of (process.env.APP_ACCESS_CODES ?? '').split(/[,;\n]/)) {
    const code = normalizeCode(pair.split(':')[0] ?? '')
    if (code) codes.add(code)
  }
  return codes
}

// ---------- Supabase (server side, with the secret key) ----------

let admin: SupabaseClient | null = null

export function supabaseAdmin(): SupabaseClient {
  if (admin) return admin
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url) throw new ConfigError('VITE_SUPABASE_URL is not set on the server.')
  if (!key) throw new ConfigError('SUPABASE_SECRET_KEY is not set on the server.')
  admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  return admin
}

export interface Profile {
  id: string
  email: string
  name: string
  access_code: string
  credits: number
}

export function isOwner(email: string): boolean {
  const owner = (process.env.OWNER_EMAIL ?? '').trim().toLowerCase()
  return owner !== '' && owner === email.trim().toLowerCase()
}

// Checks the request's sign-in (Authorization: Bearer <Supabase access
// token>), that the account was made with an access code, and that the code
// is still in APP_ACCESS_CODES. Returns the profile, or a Response to send back.
export async function authenticate(request: Request): Promise<Profile | Response> {
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json({ error: 'Sign in to use this.' }, 401)

  const db = supabaseAdmin()
  const { data: userData, error: userError } = await db.auth.getUser(token)
  if (userError || !userData.user) {
    return json({ error: 'Your sign-in has expired. Sign out and sign in again.' }, 401)
  }

  const { data: profile, error } = await db.from('profiles').select('*').eq('id', userData.user.id).maybeSingle()
  if (error) throw new ConfigError(`Couldn’t read accounts (${error.message}). Has supabase/schema.sql been run?`)
  if (!profile) {
    return json({ error: 'This account wasn’t created with an access code. Create your account in the app.' }, 403)
  }
  if (!allowedCodes().has(normalizeCode(profile.access_code))) {
    return json({ error: 'Your access code isn’t active any more.' }, 403)
  }
  return { ...profile, credits: Number(profile.credits) } as Profile
}

// ---------- Credits ----------
// 1 credit = $0.01 of Claude usage, at Anthropic's price for Claude Haiku 5.5:
// $0.10 per million input tokens and $0.50 per million output tokens, or
// $0.50 and $2.50 for a request over 100,000 input tokens.

export function creditsFor(inputTokens: number, outputTokens: number): number {
  const big = inputTokens > 100_000
  const dollars = (inputTokens * (big ? 0.5 : 0.1) + outputTokens * (big ? 2.5 : 0.5)) / 1_000_000
  return Math.round(dollars * 100 * 10_000) / 10_000
}

export async function spendCredits(profile: Profile, action: string, inputTokens: number, outputTokens: number) {
  const credits = creditsFor(inputTokens, outputTokens)
  const db = supabaseAdmin()
  const { data, error } = await db.rpc('spend_credits', { p_user: profile.id, p_amount: credits })
  if (error) throw new ConfigError(`Couldn’t update credits (${error.message}).`)
  await db.from('usage').insert({
    user_id: profile.id,
    action,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    credits,
  })
  return Number(data)
}
