// Admin-triggered episode tagging. Two modes:
//   - Backfill: the admin "Run backfill" button calls this repeatedly (each
//     call processes one bounded chunk within the serverless time budget);
//     the frontend keeps calling it back-to-back until `remaining` hits 0 —
//     no cron cadence involved, so the ~38k-episode archive finishes in under
//     an hour instead of the 250+ days a once-daily rotation would take.
//   - Manual single run: same endpoint, just called once from the admin UI.
//
// New episodes get tagged separately, inside the daily harvest cron
// (pages/api/cron/harvest-episodes.js) — that path stays cron-based since it's
// a small daily volume, well within the time budget.

import { tagUntaggedEpisodes, refreshShowSpecialtyShare } from '../../../lib/episode-tagger';
import { isAdminAuthenticated } from '../../../lib/admin-auth';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  // Never cache — this mutates state and must run fresh on every call.
  // Browsers/CDNs can otherwise serve a stale 304 for an identical GET URL,
  // making a real retry look like a no-op.
  res.setHeader('Cache-Control', 'no-store');
  if (!isAdminAuthenticated(req)) return res.status(401).json({ error: 'Unauthorized' });
  try {
    if (req.method !== 'POST') { res.setHeader('Allow', ['POST']); return res.status(405).json({ error: 'Method not allowed' }); }
    // Capped at 80 = 4 AI calls = 2 rounds through the tagger's 2-lane pool,
    // leaving room for each call's one retry inside Vercel's 60 s cap (120
    // hit the cap during the 2026-12 re-tag once Perplexity started refusing
    // calls). Tags are written only after every call of a batch returns, so a
    // batch that gets killed saves nothing. (The admin button asks for 300;
    // the cap wins.)
    const claimSize = Math.min(parseInt(req.query.claimSize, 10) || 80, 80);
    const result = await tagUntaggedEpisodes({ claimSize, trigger: 'backfill' });
    // End of a backfill: rebuild the per-show specialty summary once.
    if (result.status === 'ok' && result.remaining === 0) {
      result.sharesRefreshed = await refreshShowSpecialtyShare();
    }
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({ error: String(err.message || err) });
  }
}
