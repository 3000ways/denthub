import { supabase } from './supabase';

// Authorization header for our own API routes when the visitor is signed in
// (the Supabase session token); {} when signed out. Routes verify it with the
// service-role client's auth.getUser(token).
export async function authHeaders() {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch { return {}; }
}
