// Shared Cloudflare Turnstile check + visitor fingerprint for the public write
// routes (/api/submit, /api/report, /api/voice-vote). One copy instead of three
// (QA F16/F17): fails closed, times out, never throws.
import crypto from 'crypto';

export async function verifyTurnstile(token, ip) {
  if (!process.env.TURNSTILE_SECRET_KEY || !token) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: process.env.TURNSTILE_SECRET_KEY, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    return data.success === true;
  } catch {
    return false;
  }
}

// First hop of x-forwarded-for (Vercel sets it; the first entry is the client).
export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

// Salted, non-reversible fingerprint — enough for throttles, never the raw address.
export function hashIp(ip) {
  const salt = process.env.TURNSTILE_SECRET_KEY || 'denthub-report-salt';
  return crypto.createHash('sha256').update(`${salt}:${ip}`).digest('hex');
}
