/** @type {import("next").NextConfig} */

// Baseline security headers (audit security #11). CSP is deliberately omitted for
// now — it needs care given inline styles + the GA snippet — and is tracked as a
// follow-up; these are the high-value, low-risk headers.
// Content Security Policy — REPORT-ONLY for now (QA X12). Violations are POSTed
// to /api/csp-report and show up in the Vercel function log; nothing is blocked.
// Once the log has been quiet for a couple of weeks, rename the header to
// Content-Security-Policy. Inline scripts/styles are allowed because Next.js
// and every component use them; the value of the policy is the host allowlist.
const SUPABASE_HOST = (() => { try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://zbwwzlvmtjftqpjkqpfz.supabase.co').host; } catch { return 'zbwwzlvmtjftqpjkqpfz.supabase.co'; } })();
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://challenges.cloudflare.com https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https: http:",
  "media-src 'self' blob: https: http:",
  `connect-src 'self' https://${SUPABASE_HOST} wss://${SUPABASE_HOST} https://www.google-analytics.com https://analytics.google.com https://region1.google-analytics.com https://www.googletagmanager.com https://vitals.vercel-insights.com https://challenges.cloudflare.com`,
  "frame-src https://challenges.cloudflare.com https://accounts.google.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
  "report-uri /api/csp-report",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy-Report-Only', value: CSP },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const PRIVATE_PATHS = [
  '/admin', '/admin/:path*', '/saved', '/profile', '/creator/:path*',
  '/my-resources', '/my-listening', '/ce-report',
];

const nextConfig = {
  reactStrictMode: true,
  // Card artwork goes through /_next/image (lib/image-ladder.js `thumb`) so a
  // 3000×3000 podcast cover becomes a ~10 KB tile. Any host: cover art lives on
  // hundreds of podcast CDNs. Optimized copies are cached 30 days on Vercel.
  images: {
    remotePatterns: [{ protocol: 'https', hostname: '**' }, { protocol: 'http', hostname: '**' }],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    formats: ['image/webp'],
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Private / signed-in pages: tell search engines not to index them. A
      // header (not robots.txt Disallow) so Google can fetch the page and see it.
      ...PRIVATE_PATHS.map(source => ({ source, headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] })),
    ];
  },
};
module.exports = nextConfig;
