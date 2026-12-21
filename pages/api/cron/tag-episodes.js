// Daily episode tagging (QA finding F3, 2026-12).
//
// Why its own cron: tagging used to piggy-back on the harvest cron and only ran
// when the harvest finished with spare time — which, with 175 podcasts, it
// almost never did. From 5 Oct to 15 Dec 2026 no new episode was tagged, so the
// specialty picker, /browse?tag=, the scoped search and the commute filter all
// served ten-week-old episodes. This endpoint runs every day on its own budget.
//
// Rounds: each round claims up to CLAIM newest-first untagged episodes (see
// migration 0035) and tags them with one Perplexity call per 20 episodes. We
// keep going while there is backlog and time (Vercel caps the function at 60 s).
//
// Guard: Vercel Cron's `Authorization: Bearer <CRON_SECRET>`, `?secret=`, or an
// admin cookie (same pattern as harvest-episodes).

import { tagUntaggedEpisodes, refreshShowSpecialtyShare } from '../../../lib/episode-tagger';
import { isAdminAuthenticated } from '../../../lib/admin-auth';

export const config = { maxDuration: 60 };

const CLAIM = 60;           // episodes per round = 3 AI calls through the tagger's small pool
const BUDGET_MS = 40000;    // stop starting rounds after this
const MAX_ROUNDS = 6;

function authorized(req) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.authorization || '';
  if (secret && header === `Bearer ${secret}`) return true;
  if (secret && (req.query.secret || '') === secret) return true;
  if (isAdminAuthenticated(req)) return true;
  return false;
}

export default async function handler(req, res) {
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized' });
  const startedAt = Date.now();
  const rounds = [];
  try {
    for (let i = 0; i < MAX_ROUNDS; i++) {
      if (Date.now() - startedAt > BUDGET_MS) break;
      const r = await tagUntaggedEpisodes({ claimSize: CLAIM, trigger: 'cron' });
      rounds.push({ status: r.status, tagged: r.tagged || 0, attempted: r.attempted || 0, remaining: r.remaining });
      // remaining null = the count failed, not "done": keep going while rounds claim work.
      if (r.status !== 'ok' || !r.attempted || r.remaining === 0) break;
    }
    const tagged = rounds.reduce((n, r) => n + r.tagged, 0);
    const remaining = rounds.length ? rounds[rounds.length - 1].remaining : null;
    // Keep the per-show specialty summary (home-page "I'm a…" scoping) current.
    const sharesRefreshed = tagged > 0 && Date.now() - startedAt < 52000 ? await refreshShowSpecialtyShare() : false;
    return res.status(200).json({ ok: true, tagged, remaining, rounds, sharesRefreshed, elapsedMs: Date.now() - startedAt });
  } catch (err) {
    console.error('[tag-episodes] error:', err.message);
    return res.status(500).json({ error: String(err.message || err), rounds, elapsedMs: Date.now() - startedAt });
  }
}
