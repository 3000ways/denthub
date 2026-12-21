// Turn a supabase-js write error into one plain sentence and a hint about
// whether signing in again would help (QA F19). supabase-js does not throw on
// failure: callers must look at `error` and then come here.
export function isAuthError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return code === 'PGRST301' || code === '42501' || error.status === 401 || /jwt|not authenticated|invalid token|session/.test(msg);
}

export function friendlyWriteError(error, what = 'save that') {
  if (!error) return null;
  if (isAuthError(error)) return `Your sign-in has expired, so we couldn't ${what}. Please sign in again and retry.`;
  const code = String(error.code || '');
  if (code === '23505') return `That's already on your list.`;
  if (code === '23514' || code === '23503') return `We couldn't ${what}: the request didn't pass a safety check.`;
  if (/network|fetch|failed to fetch/i.test(String(error.message || ''))) return `No connection, so we couldn't ${what}. Please try again.`;
  return `Sorry, we couldn't ${what} just now. Please try again.`;
}
