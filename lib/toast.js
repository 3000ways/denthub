// Tiny page-wide notice for things that happen off-screen (QA finding F19:
// saves, follows, votes and claims used to fail silently). No state library:
// callers fire a DOM event, <Toast/> in pages/_app.js shows it for a few
// seconds. Safe to call during SSR (no-op).
export function showToast(message, { kind = 'error', ms = 5000 } = {}) {
  if (typeof window === 'undefined' || !message) return;
  try { window.dispatchEvent(new CustomEvent('tdc:toast', { detail: { message: String(message), kind, ms } })); } catch {}
}
