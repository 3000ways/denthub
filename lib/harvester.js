// Episode harvester (Phase A).
//
// Reads the list of published podcasts from the Supabase `resources` table,
// fetches each show's RSS feed (following pagination so we capture the full
// back-catalog, not just the first page), and upserts every episode into the
// Supabase `episodes` table.
//
// RSS-first by design: for our shows we already have the feed URL stored,
// and the major hosts (Libsyn, Buzzsprout, Captivate, Transistor, Art19, ...)
// publish the complete catalog in the feed. No external search API dependency.
//
// Per-show progress is tracked in `harvest_state`, which lets a run process the
// least-recently-harvested shows first (so a tight serverless time budget still
// makes steady progress) and powers the coverage report.

import { getSupabaseAdmin } from './supabase-admin';
import { adminListResources, adminGetResource, adminUpdateResource } from './resources-db-admin';
import { resolveFeedUrl, resolvePodcastFeed } from './resolve-feed';
import { cleanEpisodeDescription } from './clean-description';
import { selectEpisodesToWrite, chunk, runPool } from './harvest-plan';

// Re-export so existing importers (fix-feeds.js) keep working after the move.
export { resolveFeedUrl } from './resolve-feed';

const DESC_CAP   = 4000;  // ~4 KB cap on stored description (keeps DB + index lean)
const MAX_PAGES  = 50;    // safety cap on RSS pagination chasing
const MAX_ITEMS  = 5000;  // safety cap on episodes harvested per show
const FEED_TIMEOUT     = 15000; // default per-fetch timeout
const FEED_TIMEOUT_MAX = 30000; // cap for a single slow big-feed download
const WALL_CLOCK_MS    = 48000; // hard ceiling per invocation (well under Vercel's 60s, leaving margin for post-processing + network)
// Throughput (2026-12-26). The nightly run used to refresh ~17 shows a day, so
// a 175-show catalog took ~10 days to cycle and the 12 biggest shows never
// refreshed at all: most feeds have no pagination, so every refresh re-upserted
// the whole catalog in 500-row chunks, and the PostgREST connection (role
// `authenticator`) has an 8 s statement_timeout that those chunks blew.
const UPSERT_CHUNK        = 100; // rows per upsert statement — comfortably under the 8 s limit
const RECENT_WINDOW       = 40;  // newest episodes re-written on every refresh (catches edits); older ones only when their guid is new
const HARVEST_CONCURRENCY = 4;   // shows harvested in parallel (the work is network-bound)
const FETCH_RETRY_MS      = 1200; // pause before the one retry of a network-level fetch failure
// Browser-like UA: many podcast hosts return 403/empty to identified bots, so
// fetch (and the feed verifier in fix-feeds) present as a normal browser.
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// ─── Airtable: which shows to harvest ────────────────────────────────────────

// Shows harvested from other people's feeds, and the ids of OUR OWN shows.
// The Dental Commute's Journal Briefings (Source = tdc_original) are never
// harvested: their feed is ours and their episode rows are written directly by
// the briefings publisher. Their ids are returned separately so the orphan
// pruner can leave them alone (it once deleted four published briefings).
async function fetchPublishedPodcasts() {
  const records = await adminListResources({
    type: 'Podcast', status: 'Published', hasRss: true,
    select: 'id, name, rss_feed_url, source',
  });
  const own = new Set(records.filter(r => r.fields['Source'] === 'tdc_original').map(r => r.id));
  const shows = records.filter(r => !own.has(r.id)).map(r => ({
    id: r.id,
    name: r.fields['Name'] || '(untitled)',
    rssUrl: r.fields['RSS Feed URL'],
  }));
  shows.ownIds = own;
  return shows;
}

// ─── RSS / Atom parsing ──────────────────────────────────────────────────────

function getTag(xml, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = xml.match(re);
  return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : null;
}
function getAttr(xml, tag, attr) {
  const re = new RegExp(`<${tag}[^>]*\\s${attr}=["']([^"']*)["'][^>]*>`, 'i');
  const m = xml.match(re);
  return m ? m[1] : null;
}
function stripHtml(str) {
  return (str || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#\d+;/g, '').replace(/&[a-z]+;/g, '').replace(/\s+/g, ' ').trim();
}

// itunes:duration may be "3723", "62:03", or "1:02:03".
function parseDuration(raw) {
  if (!raw) return null;
  const s = raw.trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const parts = s.split(':').map(n => parseInt(n, 10));
  if (parts.some(isNaN)) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

// The "next page" link of a paginated feed (RFC 5005 / Atom rel="next").
function findNextPage(xml) {
  const linkTags = xml.match(/<(?:atom:)?link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    if (/rel=["']next["']/i.test(tag)) {
      const href = tag.match(/href=["']([^"']+)["']/i);
      if (href) return href[1];
    }
  }
  return null;
}

function parseItems(xml, showArtFallback) {
  const showArt = getAttr(xml, 'itunes:image', 'href') || getTag(xml, 'url') || showArtFallback || null;
  const items = [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)];

  return items.map(([, item]) => {
    const title    = stripHtml(getTag(item, 'title')) || 'Untitled episode';
    const link     = getTag(item, 'link');
    const enclosure = getAttr(item, 'enclosure', 'url');
    const pubDate  = getTag(item, 'pubDate');
    const parsed   = pubDate ? new Date(pubDate) : null;
    // Prefer description / itunes:summary (a blurb). Deliberately NOT
    // content:encoded, which is where some shows dump full transcripts —
    // those are a Phase C concern, captured separately, not here.
    const rawDesc  = getTag(item, 'description') || getTag(item, 'itunes:summary') || '';
    const image    = getAttr(item, 'itunes:image', 'href') || showArt;

    // Stable per-episode id: <guid>, else the audio URL, else the link, else
    // a title+date composite. Used with show_resource_id to dedupe on upsert.
    const guid = getTag(item, 'guid') || enclosure || link || `${title}::${pubDate || ''}`;

    return {
      guid,
      title,
      description: cleanEpisodeDescription(stripHtml(rawDesc)).slice(0, DESC_CAP),
      published_at: parsed && !isNaN(parsed.getTime()) ? parsed.toISOString() : null,
      link: link || null,
      audio_url: enclosure || null,
      image: image || null,
      duration_seconds: parseDuration(getTag(item, 'itunes:duration')),
    };
  });
}

async function fetchFeedText(url, timeoutMs = FEED_TIMEOUT, deadline = Infinity) {
  const attempt = async (ms) => {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(ms),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  };
  try {
    return await attempt(timeoutMs);
  } catch (err) {
    // "fetch failed" is undici's network-level failure (reset, DNS, TLS). The
    // feeds that log it fetch fine a moment later, so retry once, within what
    // is left of this show's deadline. HTTP errors and timeouts are not retried.
    const network = /fetch failed/i.test(String(err && err.message));
    const left = deadline === Infinity ? timeoutMs : deadline - Date.now() - FETCH_RETRY_MS;
    if (!network || left < 3000) throw err;
    await new Promise(r => setTimeout(r, FETCH_RETRY_MS));
    return attempt(Math.min(timeoutMs, left));
  }
}

// resolveFeedUrl (platform-page → feed) now lives in lib/resolve-feed.js so the
// Research agent and this harvester share one implementation. Re-exported below
// for existing importers (e.g. pages/api/admin/fix-feeds.js).

// Normalized key for grouping shows that point at the same feed (exact-duplicate
// resources added multiple times in Airtable).
function feedKey(url) {
  return (url || '')
    .trim().toLowerCase()
    .replace('://rss.buzzsprout.com', '://feeds.buzzsprout.com') // same feed, two host aliases
    .replace(/\/+$/, '');
}

async function countEpisodesById(admin, showId) {
  const { count } = await admin
    .from('episodes')
    .select('id', { count: 'exact', head: true })
    .eq('show_resource_id', showId);
  return count || 0;
}

// Deletes a show's episodes during dedup/orphan pruning — but NEVER deletes an
// episode that a user has data attached to. Episodes cascade-delete into
// listening_progress (CE history), episode_bookmarks, pins, and reports, so
// blindly removing a show's episodes would silently destroy irreplaceable user
// records (e.g. a dentist's CE documentation). We therefore protect any episode
// referenced by user data and delete only the rest.
async function deleteEpisodesById(admin, showId) {
  const { data: eps } = await admin.from('episodes').select('id').eq('show_resource_id', showId);
  const ids = (eps || []).map(e => e.id);
  if (ids.length === 0) return 0;

  // Collect episode ids referenced by user data (chunk the .in() lookups so a
  // large back-catalog doesn't overflow the query).
  const CHUNK = 200;
  const protectedIds = new Set();
  for (const table of ['listening_progress', 'episode_bookmarks', 'pins']) {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const slice = ids.slice(i, i + CHUNK);
      const { data } = await admin.from(table).select('episode_id').in('episode_id', slice);
      (data || []).forEach(r => { if (r.episode_id != null) protectedIds.add(r.episode_id); });
    }
  }

  const deletable = ids.filter(id => !protectedIds.has(id));
  if (deletable.length === 0) return 0;
  for (let i = 0; i < deletable.length; i += CHUNK) {
    await admin.from('episodes').delete().in('id', deletable.slice(i, i + CHUNK));
  }
  return deletable.length;
}

// Reads a feed and follows rel="next" pagination to assemble the catalog.
// `deadline` (epoch ms) bounds total time for this show; each page fetch is
// allowed up to the time remaining (capped at FEED_TIMEOUT_MAX) so a single
// slow big-feed download gets real headroom without overrunning the function.
// `maxPages` lets an incremental refresh fetch only the newest page.
//
// Returns { episodes, showArt }. `showArt` is the channel-level artwork
// (<itunes:image> or <image><url>) from the first page — the show's own cover,
// which feeds the resource-icon "auto box" (Airtable "Auto Image URL").
async function fetchAllEpisodes(rssUrl, deadline = Infinity, maxPages = MAX_PAGES) {
  const seen = new Map(); // guid -> episode (first/newest wins)
  let url = rssUrl;
  let pages = 0;
  let showArt = null;

  while (url && pages < maxPages && seen.size < MAX_ITEMS) {
    const remaining = deadline === Infinity ? FEED_TIMEOUT : deadline - Date.now();
    if (remaining <= 0) break;
    const xml = await fetchFeedText(url, Math.min(FEED_TIMEOUT_MAX, remaining), deadline);
    if (pages === 0) showArt = getAttr(xml, 'itunes:image', 'href') || getTag(xml, 'url') || null;
    for (const ep of parseItems(xml)) {
      if (!seen.has(ep.guid)) seen.set(ep.guid, ep);
    }
    const next = findNextPage(xml);
    url = next && next !== url ? next : null;
    pages += 1;
  }
  return { episodes: [...seen.values()].slice(0, MAX_ITEMS), showArt };
}

// Write the show's RSS cover art into Airtable's "Auto Image URL" field (the
// machine "auto box" of the resource-icon ladder). Best-effort and idempotent —
// any failure is swallowed so it can never fail a harvest. Never touches the
// human "Image URL" field, so a hand-picked or owner logo is always safe.
async function updateAirtableAutoImage(showId, showArt) {
  if (!showArt) return;
  try {
    await adminUpdateResource(showId, { 'Auto Image URL': showArt });
  } catch { /* never fail the harvest over an artwork write */ }
}

// ─── Supabase writes ─────────────────────────────────────────────────────────

// Every guid we already hold for a show, paged past PostgREST's 1,000-row cap
// (a long-running show can have 2,500+).
async function loadExistingGuids(admin, showId) {
  const guids = new Set();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from('episodes').select('guid').eq('show_resource_id', showId)
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    (data || []).forEach(r => guids.add(r.guid));
    if (!data || data.length < PAGE) break;
  }
  return guids;
}

// Writes the episodes worth writing (see selectEpisodesToWrite) in small
// chunks. `existingGuids` null = never-seeded show, write everything. Returns
// the number of rows written.
async function upsertEpisodes(admin, show, episodes, existingGuids = null) {
  const toWrite = selectEpisodesToWrite(episodes, existingGuids, RECENT_WINDOW);
  if (!toWrite.length) return 0;
  const rows = toWrite.map(ep => ({
    show_resource_id: show.id,
    show_name: show.name,
    guid: ep.guid,
    title: ep.title,
    description: ep.description,
    published_at: ep.published_at,
    link: ep.link,
    audio_url: ep.audio_url,
    image: ep.image,
    duration_seconds: ep.duration_seconds,
    updated_at: new Date().toISOString(),
    // created_at and fts deliberately omitted: created_at keeps its insert
    // default and is preserved on update; fts is a generated column.
  }));

  for (const part of chunk(rows, UPSERT_CHUNK)) {
    const { error } = await admin
      .from('episodes')
      .upsert(part, { onConflict: 'show_resource_id,guid' });
    if (error) throw new Error(error.message);
  }
  return rows.length;
}

// Harvest ONE show: resolve its feed, read the newest page (or the full
// back-catalog for a never-seeded show), write what changed, record the
// outcome in harvest_state and refresh the auto artwork. Never throws — the
// outcome (ok/error) is returned and stored. Shared by the nightly batch and
// the single-show refresh-on-view so both behave identically.
export async function harvestOne(admin, show, { deadline, seeded }) {
  const now = () => new Date().toISOString();
  try {
    const feedUrl = await resolveFeedUrl(show.rssUrl);
    const { episodes, showArt } = await fetchAllEpisodes(feedUrl, deadline, seeded ? 1 : MAX_PAGES);
    const existing = seeded ? await loadExistingGuids(admin, show.id) : null;
    const written = await upsertEpisodes(admin, show, episodes, existing);
    const total = await countEpisodesById(admin, show.id);
    await admin.from('harvest_state').update({
      last_harvested_at: now(),
      last_status: 'ok',
      last_error: null,
      episode_count: total,
      show_name: show.name,
      feed_url: show.rssUrl,
      updated_at: now(),
    }).eq('show_resource_id', show.id);
    // Refresh the resource-icon "auto box" with the show's own RSS cover art.
    await updateAirtableAutoImage(show.id, showArt);
    return { show: show.name, fetched: episodes.length, written, total, status: 'ok' };
  } catch (err) {
    await admin.from('harvest_state').update({
      last_harvested_at: now(),
      last_status: 'error',
      last_error: String(err.message || err).slice(0, 500),
      updated_at: now(),
    }).eq('show_resource_id', show.id);
    return { show: show.name, status: 'error', error: String(err.message || err) };
  }
}

// ─── Orchestration ───────────────────────────────────────────────────────────

// Harvests up to `limit` shows, least-recently-harvested first, stopping early
// if `timeBudgetMs` is exhausted so the serverless function never times out.
// Also de-duplicates: when several Airtable records share one feed it keeps a
// single canonical show and purges the others' (duplicate) episodes, and removes
// episodes for shows no longer present in Airtable.
export async function harvestBatch({ limit = 75, timeBudgetMs = 38000 } = {}) {
  const startedAt = Date.now();
  const admin = getSupabaseAdmin();

  // 1. Reconcile the show list from Airtable into harvest_state.
  const shows = await fetchPublishedPodcasts();
  const airtableHealthy = shows.length > 50; // guard before any destructive prune
  if (shows.length) {
    await admin.from('harvest_state').upsert(
      shows.map(s => ({
        show_resource_id: s.id,
        show_name: s.name,
        feed_url: s.rssUrl,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: 'show_resource_id' }
    );
  }
  const showById = new Map(shows.map(s => [s.id, s]));

  // 2. De-duplicate by feed: group shows that point at the same feed, keep the
  //    one that already has the most episodes (tie-break by id), and mark the
  //    rest as duplicates, deleting their (redundant) episodes.
  const { data: countRows } = await admin
    .from('harvest_state')
    .select('show_resource_id, episode_count');
  const countById = new Map((countRows || []).map(r => [r.show_resource_id, r.episode_count || 0]));

  const groups = new Map();
  for (const s of shows) {
    const key = feedKey(s.rssUrl);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }

  const canonical = new Set();
  let duplicatesMarked = 0;
  let dupEpisodesDeleted = 0;
  for (const group of groups.values()) {
    group.sort((a, b) => (countById.get(b.id) || 0) - (countById.get(a.id) || 0) || (a.id < b.id ? -1 : 1));
    canonical.add(group[0].id);
    for (const dup of group.slice(1)) {
      if (Date.now() - startedAt > timeBudgetMs) break;
      dupEpisodesDeleted += await deleteEpisodesById(admin, dup.id);
      duplicatesMarked += 1;
      await admin.from('harvest_state').update({
        last_status: 'duplicate',
        last_error: `Duplicate of "${group[0].name}"`,
        episode_count: 0,
        last_harvested_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq('show_resource_id', dup.id);
    }
  }

  // 3. Prune orphans: shows we've harvested before that are no longer published
  //    in Airtable (e.g. deleted/merged). Guarded by a healthy Airtable read.
  let orphanEpisodesDeleted = 0;
  if (airtableHealthy) {
    const activeIds = new Set(shows.map(s => s.id));
    const ownIds = shows.ownIds || new Set();
    for (const row of countRows || []) {
      if (activeIds.has(row.show_resource_id)) continue;
      // Our own Journal Briefings shows are not harvested, so they are absent
      // from `shows` — but they are not orphans. Drop any stray harvest_state
      // row (refresh-on-view used to create one) and keep their episodes.
      if (ownIds.has(row.show_resource_id)) { await admin.from('harvest_state').delete().eq('show_resource_id', row.show_resource_id); continue; }
      if (Date.now() - startedAt > timeBudgetMs) break;
      orphanEpisodesDeleted += await deleteEpisodesById(admin, row.show_resource_id);
      await admin.from('harvest_state').delete().eq('show_resource_id', row.show_resource_id);
    }
  }

  // 4. Pick the least-recently-harvested canonical shows to harvest this run.
  const { data: stateRows } = await admin
    .from('harvest_state')
    .select('show_resource_id, last_harvested_at')
    .order('last_harvested_at', { ascending: true, nullsFirst: true });

  const queue = (stateRows || [])
    .filter(r => canonical.has(r.show_resource_id))
    .slice(0, limit);

  // 5. Harvest the queue, HARVEST_CONCURRENCY shows at a time, until the time
  //    budget is spent. A lane only picks up a new show while budget remains;
  //    each show's own deadline is capped so nothing can run past Vercel's 60 s.
  const results = [];
  const outOfTime = () => Date.now() - startedAt > timeBudgetMs;
  await runPool(queue, HARVEST_CONCURRENCY, async ({ show_resource_id }) => {
    const show = showById.get(show_resource_id);
    if (!show) return;
    const deadline = Math.min(startedAt + WALL_CLOCK_MS, Date.now() + FEED_TIMEOUT_MAX);
    // Already-seeded shows only need the newest page (new episodes sit at the
    // top); brand-new shows get the full back-catalog. Avoids re-downloading
    // a 1,500-episode feed on every refresh.
    const seeded = (countById.get(show.id) || 0) > 0;
    results.push(await harvestOne(admin, show, { deadline, seeded }));
  }, outOfTime);

  return {
    processed: results.length,
    written: results.reduce((n, r) => n + (r.written || 0), 0),
    errors: results.filter(r => r.status === 'error').length,
    concurrency: HARVEST_CONCURRENCY,
    totalShows: shows.length,
    canonicalShows: canonical.size,
    duplicatesMarked,
    dupEpisodesDeleted,
    orphanEpisodesDeleted,
    elapsedMs: Date.now() - startedAt,
    results,
  };
}

// Refresh a SINGLE show's archive on demand — powers "refresh-on-view" so the
// "All Episodes" list is current the moment a visitor opens a podcast page,
// without waiting for the nightly batch. Throttled: if the show was harvested
// within `throttleMs`, it's a no-op that just reports the current count (so a
// popular show isn't re-harvested on every page view). Only ever touches this
// one show; feed URL is looked up server-side (never client-supplied).
// ─── Verified single-episode registration ────────────────────────────────────
// Used by /api/upsert-episode when a visitor presses Play on an episode the
// nightly harvest has not stored yet. The browser only tells us WHICH episode
// (show id + guid / audio URL); everything written comes from the show's own
// RSS feed, so nobody can plant an episode a show never published. Returns the
// episode row id, or null when the show is not a harvestable published podcast
// or the episode is not in its feed. First page of the feed only (new episodes
// are at the top); a small in-memory cache absorbs repeated plays.
const VERIFY_CACHE = new Map(); // feedUrl -> { at, episodes }
const VERIFY_CACHE_MS = 10 * 60 * 1000;
function sameAudio(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  try { const u = new URL(a), v = new URL(b); return u.hostname === v.hostname && u.pathname === v.pathname; } catch { return false; }
}
export async function registerEpisodeFromFeed(showId, { guid, audioUrl }) {
  const rec = await adminGetResource(showId, { select: 'id, name, type, status, rss_feed_url, source' });
  const f = rec?.fields || {};
  if (!rec || f.Type !== 'Podcast' || f.Status !== 'Published' || !f['RSS Feed URL'] || f.Source === 'tdc_original') return null;
  const admin = getSupabaseAdmin();

  // Already archived? Hand back the row without touching the feed.
  if (guid) {
    const { data } = await admin.from('episodes').select('id').eq('show_resource_id', showId).eq('guid', guid).limit(1);
    if (data?.length) return data[0].id;
  }
  if (audioUrl) {
    const { data } = await admin.from('episodes').select('id').eq('show_resource_id', showId).eq('audio_url', audioUrl).limit(1);
    if (data?.length) return data[0].id;
  }

  const feedUrl = f['RSS Feed URL'];
  let cached = VERIFY_CACHE.get(feedUrl);
  if (!cached || Date.now() - cached.at > VERIFY_CACHE_MS) {
    const xml = await fetchFeedText(feedUrl, 8000);
    cached = { at: Date.now(), episodes: parseItems(xml) };
    VERIFY_CACHE.set(feedUrl, cached);
  }
  const ep = cached.episodes.find(e => (guid && e.guid === guid) || sameAudio(e.audio_url, audioUrl));
  if (!ep || !ep.audio_url) return null;

  await upsertEpisodes(admin, { id: rec.id, name: f.Name || '(untitled)' }, [ep]);
  const { data: row } = await admin.from('episodes').select('id').eq('show_resource_id', showId).eq('guid', ep.guid).single();
  return row?.id ?? null;
}

export async function harvestShow(showId, { throttleMs = 6 * 60 * 60 * 1000 } = {}) {
  if (!showId) return { skipped: true, reason: 'no_id' };
  const admin = getSupabaseAdmin();

  const { data: stateRow } = await admin
    .from('harvest_state')
    .select('show_name, feed_url, episode_count, last_harvested_at, last_status')
    .eq('show_resource_id', showId)
    .maybeSingle();

  const episodeCount = stateRow?.episode_count || 0;

  // Duplicate shows are covered by their canonical twin — never harvest here.
  if (stateRow?.last_status === 'duplicate') {
    return { skipped: true, reason: 'duplicate', total: episodeCount };
  }

  // Throttle: harvested recently and last run was fine → cheap no-op. (An
  // errored last run is allowed to retry immediately.)
  if (stateRow?.last_harvested_at && stateRow.last_status !== 'error' &&
      Date.now() - new Date(stateRow.last_harvested_at).getTime() < throttleMs) {
    return { skipped: true, reason: 'throttled', total: episodeCount };
  }

  // Feed URL comes from harvest_state; fall back to Airtable for a brand-new
  // show we haven't tracked yet (and confirm it's actually a podcast).
  let name = stateRow?.show_name;
  let feedUrlRaw = stateRow?.feed_url;
  try {
    const rec = await adminGetResource(showId, { select: 'id, name, type, rss_feed_url, source' });
    if (rec) {
      // Our own Journal Briefings shows: the publisher writes their episode rows;
      // reading our own feed back would only churn them (and leave a
      // harvest_state row the orphan pruner once misread). Never harvest.
      if (rec.fields?.Source === 'tdc_original') {
        if (stateRow) await admin.from('harvest_state').delete().eq('show_resource_id', showId);
        return { skipped: true, reason: 'own_show', total: await countEpisodesById(admin, showId) };
      }
      if (rec.fields?.Type !== 'Podcast') return { skipped: true, reason: 'not_podcast' };
      name = rec.fields?.Name || name;
      if (!feedUrlRaw) feedUrlRaw = rec.fields?.['RSS Feed URL'];
    }
  } catch { /* fall through to no_feed */ }
  if (!feedUrlRaw) return { skipped: true, reason: 'no_feed' };

  const show = { id: showId, name: name || '(untitled)', rssUrl: feedUrlRaw };
  // Make sure a harvest_state row exists so status/count land somewhere.
  await admin.from('harvest_state').upsert(
    { show_resource_id: showId, show_name: show.name, feed_url: feedUrlRaw, updated_at: new Date().toISOString() },
    { onConflict: 'show_resource_id' }
  );
  // Seeded shows only need the newest page; a never-seen show gets the full
  // back-catalog on this first view. Same routine as the nightly batch.
  const r = await harvestOne(admin, show, { deadline: Date.now() + FEED_TIMEOUT_MAX, seeded: episodeCount > 0 });
  return r.status === 'ok'
    ? { refreshed: true, fetched: r.fetched, written: r.written, total: r.total }
    : { error: r.error };
}

// Self-heal missing feeds: find published podcasts with an empty RSS Feed URL and
// resolve one deterministically (iTunes lookup/search + homepage discovery, each
// candidate verified to return episodes), writing it back to Airtable so the show
// enters the harvest queue on its own. This closes the gap that stranded podcasts
// the Research agent added without a feed. Bounded by `limit` + `timeBudgetMs`;
// best-effort (never throws), so it's safe to call opportunistically from the cron.
export async function repairMissingFeeds({ limit = 5, timeBudgetMs = 15000 } = {}) {
  const startedAt = Date.now();

  let records = [];
  try {
    records = await adminListResources({
      type: 'Podcast', status: 'Published', hasRss: false,
      select: 'id, name, url',
    });
  } catch { return { repaired: 0, checked: 0, error: 'resources_read' }; }

  // Remember attempts (QA O15): a show that found no feed is retried after a
  // week, not on every run, and the admin can see `feed_repair_result`.
  const admin = getSupabaseAdmin();
  const ids = records.map(r => r.id);
  const recent = new Set();
  if (ids.length) {
    const { data } = await admin.from('harvest_state').select('show_resource_id, feed_repair_at').in('show_resource_id', ids);
    for (const row of data || []) if (row.feed_repair_at && Date.now() - new Date(row.feed_repair_at).getTime() < 7 * 86400000) recent.add(row.show_resource_id);
  }
  const queue = [...records.filter(r => !recent.has(r.id)), ...records.filter(r => recent.has(r.id))];

  let repaired = 0, checked = 0;
  const results = [];
  for (const rec of queue) {
    if (checked >= limit || Date.now() - startedAt > timeBudgetMs) break;
    if (recent.has(rec.id)) break;   // only shows not tried this week
    checked += 1;
    const name = rec.fields?.Name;
    const url  = rec.fields?.URL;
    const hit = await resolvePodcastFeed({ name, url });
    const note = hit && hit.feedUrl ? `found:${hit.source}` : 'no_feed_found';
    try { await admin.from('harvest_state').upsert({ show_resource_id: rec.id, show_name: name || null, feed_repair_at: new Date().toISOString(), feed_repair_result: note, updated_at: new Date().toISOString() }, { onConflict: 'show_resource_id' }); } catch { /* memory only */ }
    if (!hit || !hit.feedUrl) continue;
    try {
      await adminUpdateResource(rec.id, { 'RSS Feed URL': hit.feedUrl });
      repaired += 1;
      results.push({ name, feedUrl: hit.feedUrl, source: hit.source });
    } catch { /* skip this one on write error, keep going */ }
  }
  return { repaired, checked, total: records.length, skippedRecent: recent.size, results };
}

// Coverage report: every tracked show with how many episodes we hold and when
// it was last harvested. Lets us spot shows whose feeds look truncated.
export async function getCoverage() {
  const admin = getSupabaseAdmin();
  const { data } = await admin
    .from('harvest_state')
    .select('show_name, feed_url, episode_count, last_harvested_at, last_status, last_error')
    .order('episode_count', { ascending: true });
  return data || [];
}

// Activity stats — a "the harvester is working" snapshot for the admin tab.
// New-episode counts come from episodes.created_at (set once, on first insert),
// so no schema change is needed.
export async function getStats() {
  const admin = getSupabaseAdmin();
  const now = Date.now();
  const since = ms => new Date(now - ms).toISOString();
  const DAY = 86400000;
  const epCount = (q) => q.then(r => r.count || 0);

  const [added24h, added7d, totalEpisodes, showsRefreshed24h, errors, lastRow] = await Promise.all([
    epCount(admin.from('episodes').select('id', { count: 'exact', head: true }).gte('created_at', since(DAY))),
    epCount(admin.from('episodes').select('id', { count: 'exact', head: true }).gte('created_at', since(7 * DAY))),
    epCount(admin.from('episodes').select('id', { count: 'exact', head: true })),
    epCount(admin.from('harvest_state').select('show_resource_id', { count: 'exact', head: true })
      .gte('last_harvested_at', since(DAY)).neq('last_status', 'duplicate')),
    epCount(admin.from('harvest_state').select('show_resource_id', { count: 'exact', head: true })
      .eq('last_status', 'error')),
    admin.from('harvest_state').select('last_harvested_at')
      .order('last_harvested_at', { ascending: false, nullsFirst: false }).limit(1),
  ]);

  return {
    added24h,
    added7d,
    totalEpisodes,
    showsRefreshed24h,
    errors,
    lastHarvestAt: (lastRow.data && lastRow.data[0] && lastRow.data[0].last_harvested_at) || null,
  };
}
