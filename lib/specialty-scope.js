// Server-side helpers for scoping home-page rows to the visitor's "I'm a…" pick.
//
// Loads the show_specialty_share view (migration 0027: per show, how many of
// its tagged episodes carry each specialty) and keeps it in memory for a few
// hours — it aggregates the whole archive (~2 s), and it changes slowly.
// Pure rules live in lib/specialty-rules.js.

import { supabase } from './supabase';
import { groupShares, isOffSpecialtyShow } from './specialty-rules';

const TTL = 6 * 60 * 60 * 1000;
const PAGE = 1000;
let cached = null; // { at, by: Map }
let inflight = null;

async function fetchAll() {
  const rows = [];
  for (let from = 0; from < 20000; from += PAGE) {
    const { data, error } = await supabase
      .from('show_specialty_share')
      .select('show_resource_id, tag, tagged, total')
      .order('show_resource_id')
      .order('tag')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return groupShares(rows);
}

// Map<showId, [{tag, tagged, total}]>. Never throws: on error the home page
// simply doesn't exclude anything (same as before this existed).
export async function loadShowShares() {
  if (cached && Date.now() - cached.at < TTL) return cached.by;
  if (!inflight) {
    inflight = fetchAll()
      .then(by => { cached = { at: Date.now(), by }; return by; })
      .catch(err => { console.error('[specialty-scope] shares:', err.message); return cached ? cached.by : new Map(); })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

// The shows a visitor with this pick should see: drops shows dedicated to a
// different clinical specialty (OrthoPreneurs for an endodontist). Only for
// clinical-interest picks — a "Student" pick keeps every show.
export function eligibleShows(shows, shares, pick) {
  if (!pick || pick.kind !== 'interest' || !shares) return shows;
  return shows.filter(s => !isOffSpecialtyShow(shares.get(s.id), pick.tag));
}
