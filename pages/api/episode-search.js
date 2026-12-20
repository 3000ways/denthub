// Fast episode search over the Supabase archive (Phase A).
//
// Replaces the live, recent-only PodcastIndex search: this queries our own
// harvested copy of every episode using Postgres full-text search, so results
// are instant and cover each show's entire back-catalog with no outside API at
// query time. Response shape matches the old /api/episodes-search so the UI is
// a drop-in swap.
//
// The browser-safe anon client is fine here: the `episodes` table is public-read.

import { supabase } from '../../lib/supabase';
import { expandQuery } from '../../lib/search-synonyms';

function formatDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDuration(secs) {
  if (!secs) return null;
  const m = Math.floor(secs / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

export default async function handler(req, res) {
  const { q, max = '20', tag, offset = '0' } = req.query;
  if (!q || q.trim().length < 2) {
    return res.status(400).json({ error: 'Query too short' });
  }
  const query = q.trim().slice(0, 200);
  const maxN = Math.min(parseInt(max, 10) || 20, 50);
  // The ranked function only ranks the best 200 matches, so paging stops there.
  const offsetN = Math.min(Math.max(parseInt(offset, 10) || 0, 0), 200);
  // Optional boost: a quiz tag (clinical interest / career stage) from the
  // home-page specialty picker. Episodes carrying it rank higher; nothing is
  // hidden (it used to be a hard filter, which cut most results).
  const boostTag = typeof tag === 'string' && tag.trim().length ? tag.trim().slice(0, 60) : null;

  try {
    // Relevance-ranked (title hits first, exact word forms over stemmed
    // look-alikes, dental synonyms) — see migration 0027.
    const { data, error } = await supabase.rpc('search_episodes', {
      p_q: query,
      p_alts: expandQuery(query),
      p_tag: boostTag,
      p_limit: maxN,
      p_offset: offsetN,
    });

    if (error) throw new Error(error.message);

    // Some feeds list the same episode twice under different GUIDs ("Rubber Dam
    // Isolation PDP026" / "Rubber Dam Isolation – PDP026"): show each once.
    const seen = new Set();
    const unique = (data || []).filter(ep => {
      const key = `${ep.show_resource_id}|${String(ep.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const episodes = unique.map(ep => ({
      id:               ep.id,
      title:            ep.title,
      podcast:          ep.show_name,
      show_name:        ep.show_name,
      show_resource_id: ep.show_resource_id,
      date:             formatDate(ep.published_at),
      description:      ep.description ? ep.description.slice(0, 220) : null,
      image:            ep.image || null,
      url:              ep.link || null,
      audio_url:        ep.audio_url || null,
      audioUrl:         ep.audio_url || null,
      duration:         formatDuration(ep.duration_seconds),
      duration_seconds: ep.duration_seconds || null,
      specialty_match:  !!ep.tag_match,
    }));

    const nextOffset = (data || []).length === maxN && offsetN + maxN < 200 ? offsetN + maxN : null;
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate');
    return res.status(200).json({ episodes, count: episodes.length, query: q, tag: boostTag, nextOffset, source: 'archive' });
  } catch (err) {
    console.error('[episode-search] error:', err.message);
    return res.status(500).json({ error: String(err.message || err) });
  }
}
