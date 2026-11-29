// GET  /api/account  →  { name, email, credits, isOwner }
// POST /api/account  { addCredits }  →  { credits }   (owner's own account only)
// Headers: Authorization: Bearer <Supabase access token>
import { ConfigError, authenticate, isOwner, json, supabaseAdmin } from './_lib/auth.js'

export async function GET(request: Request): Promise<Response> {
  try {
    const profile = await authenticate(request)
    if (profile instanceof Response) return profile
    return json({ name: profile.name, email: profile.email, credits: profile.credits, isOwner: isOwner(profile.email) })
  } catch (e) {
    if (e instanceof ConfigError) return json({ error: `Server setup problem: ${e.message}` }, 500)
    throw e
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const profile = await authenticate(request)
    if (profile instanceof Response) return profile
    if (!isOwner(profile.email)) return json({ error: 'Only the owner’s account can add credits.' }, 403)

    const body = (await request.json().catch(() => ({}))) as { addCredits?: unknown }
    const amount = Number(body.addCredits)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000) {
      return json({ error: 'Enter a number of credits between 1 and 100,000.' }, 400)
    }
    const { data, error } = await supabaseAdmin().rpc('add_credits', { p_user: profile.id, p_amount: amount })
    if (error) throw new ConfigError(`Couldn’t add credits (${error.message}).`)
    return json({ credits: Number(data) })
  } catch (e) {
    if (e instanceof ConfigError) return json({ error: `Server setup problem: ${e.message}` }, 500)
    throw e
  }
}
