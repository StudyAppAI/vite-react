// The Supabase client the app uses for accounts and saving data to them.
// VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are set in Vercel's
// Environment Variables. Both are public by design. The secret key is never
// used here; it stays on the server.

import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

// null when the variables aren't set, so the app still runs without them.
export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null
