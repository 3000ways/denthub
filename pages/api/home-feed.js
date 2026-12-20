// Logged-out home discovery feed: rotating episode carousels by goal / clinical
// area / career stage, plus the "new today" count. Identical for all users on a
// given day, so it's heavily cacheable.

import { buildDiscoverFeed, countNewToday } from '../../lib/home-feed';
import { loadShowShares } from '../../lib/specialty-scope';
import { isOffSpecialtyShow } from '../../lib/specialty-rules';

// The home page passes the admin's Discover curation (from the active layout) as
// query params so it applies in both live and draft-preview, and stays cacheable.
function parseCuration(query) {
  let hidden = [];
  try { const h = JSON.parse(query.hidden || '[]'); if (Array.isArray(h)) hidden = h.filter(t => typeof t === 'string'); } catch {}
  const counts = {};
  ['goal', 'interest', 'career'].forEach(k => {
    if (query[k] !== undefined) {
      const n = parseInt(query[k], 10);
      if (Number.isFinite(n)) counts[k] = Math.max(0, Math.min(12, n));
    }
  });
  // The visitor's "I'm a…" pick (lib/specialties.js) pins one row to the top.
  const pin = typeof query.pin === 'string' && query.pin.trim()
    ? { tag: query.pin.trim().slice(0, 60), kind: query.pinKind === 'career' ? 'career' : 'interest' }
    : null;
  return { hidden, counts, pin };
}

export default async function handler(req, res) {
  try {
    const daySeed = Math.floor(Date.now() / 86400000); // rotates once per day
    const curation = parseCuration(req.query);
    // With a clinical pick, keep shows dedicated to a different specialty out of
    // every row (an endodontist's "Marketing" row shouldn't be OrthoPreneurs).
    if (curation.pin && curation.pin.kind === 'interest') {
      const shares = await loadShowShares();
      const exclude = new Set();
      for (const [showId, rows] of shares) if (isOffSpecialtyShow(rows, curation.pin.tag)) exclude.add(showId);
      curation.excludeShows = exclude;
    }
    const [rows, newToday] = await Promise.all([
      buildDiscoverFeed(daySeed, curation),
      countNewToday(),
    ]);
    // Cache for an hour at the edge; rotation only changes daily anyway.
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).json({ rows, newToday });
  } catch (err) {
    console.error('[home-feed] error:', err.message);
    return res.status(200).json({ rows: [], newToday: 0 }); // fail soft — page just shows fewer rows
  }
}
