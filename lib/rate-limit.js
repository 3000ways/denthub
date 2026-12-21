// Durable per-key throttle backed by the rate_limit_hits table (migration 0038,
// service-role only). Serverless functions keep no memory between requests, so
// an in-process counter would reset on every cold start; this one does not.
//   await tooMany('admin_login', ipHash, 10, 60 * 60 * 1000)  → true when over the limit
//   await recordHit('admin_login', ipHash)                      → after a failed attempt
// Both are best-effort: a database hiccup never blocks a legitimate request,
// it just skips the count for that call.
import { getSupabaseAdmin } from './supabase-admin';

export async function tooMany(scope, keyHash, limit, windowMs) {
  try {
    const since = new Date(Date.now() - windowMs).toISOString();
    const { count, error } = await getSupabaseAdmin().from('rate_limit_hits')
      .select('id', { count: 'exact', head: true })
      .eq('scope', scope).eq('key_hash', keyHash).gte('hit_at', since);
    if (error) return false;
    return (count || 0) >= limit;
  } catch { return false; }
}

export async function recordHit(scope, keyHash) {
  try { await getSupabaseAdmin().from('rate_limit_hits').insert({ scope, key_hash: keyHash }); } catch { /* best-effort */ }
}
