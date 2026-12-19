// Receives Content-Security-Policy-Report-Only violation reports (next.config.js)
// and writes one compact line per report to the Vercel function log. No
// storage, no response body. When the log stays quiet for a couple of weeks the
// policy can be switched from Report-Only to enforced.
export const config = { api: { bodyParser: { sizeLimit: '20kb' } } };

export default function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const r = body['csp-report'] || body;
    const line = {
      directive: r['effective-directive'] || r['violated-directive'] || r.effectiveDirective,
      blocked: String(r['blocked-uri'] || r.blockedURL || '').slice(0, 200),
      page: String(r['document-uri'] || r.documentURL || '').slice(0, 200),
      sample: String(r['script-sample'] || r.sample || '').slice(0, 80),
    };
    if (line.directive) console.warn('[csp-report]', JSON.stringify(line));
  } catch { /* ignore malformed reports */ }
  return res.status(204).end();
}
