// AI episode tagging — replaces resource-level keyword matching with per-EPISODE
// tags. An AI reads each episode's title/description and marks which of the
// quiz's own answer options (career stage, clinical interest, "working on") it
// genuinely fits. "Recommended for You" then becomes a simple array-overlap
// query against a person's quiz answers — see recommendEpisodes in onboarding.js.
//
// Taxonomy comes from the `quiz_options` table (not a hardcoded list), so an
// admin adding/retiring a quiz option automatically changes what the tagger
// looks for next run — no code change needed.
//
// Concurrency-safe backlog processing: claim_untagged_episodes() (a Postgres
// function, see migration 0012) atomically claims a batch with
// `SELECT ... FOR UPDATE SKIP LOCKED`, so two overlapping calls (e.g. an admin
// double-click) can never grab the same rows. A row is only marked
// quiz_tagged_at (final) after its AI call succeeds; the claim marker
// (quiz_tag_claimed_at) expires after 5 minutes, so a batch that errors out
// doesn't strand its episodes — they're picked up again automatically.

import { getSupabaseAdmin } from './supabase-admin';
import { keywordTags, inheritedTags, groupShares } from './specialty-rules';

const AI_CHUNK_SIZE = 20;    // episodes per single AI call (cuts round-trips ~20x)
const DESC_CHARS    = 1200;  // was 300 — too little: the topic often sits past the intro/sponsor read

// Short definitions for the ambiguous / easily-confused tags, so the model
// doesn't over- or under-apply them. The specialty lines exist because the
// model used to miss obvious cases ("Pulp Therapy … with Modern MTA" came back
// Pediatric + Prosthodontics) and used Prosthodontics for any restorative topic.
const TAG_DEFINITIONS = {
  'Endodontics': 'root canal treatment and retreatment, pulp and periapical diagnosis, vital pulp therapy / pulp capping / pulpotomy, MTA and bioceramics, apical surgery, cracked teeth, dental trauma, endodontic pain and anesthesia — tag it whenever the clinical topic is endodontic, even on a general-dentistry show',
  'Orthodontics': 'braces, clear aligners, tooth movement, malocclusion, growth and expansion, and orthodontic practice/business topics',
  'Periodontics': 'gum disease, periodontal therapy and surgery, grafting, peri-implantitis, crown lengthening',
  'Oral surgery': 'extractions and third molars, implant surgery, bone grafting, sinus lifts, sedation, orthognathic and maxillofacial surgery',
  'Prosthodontics': 'crowns, bridges, veneers, dentures, implant restorations, full-arch and occlusal rehabilitation — NOT for general business, marketing or non-restorative clinical topics',
  'Pediatric': 'treating children: primary teeth, pediatric behavior management, pediatric pulp therapy, fluoride/SDF in kids',
  'TMD': 'temporomandibular joint disorder — jaw joint pain, clicking, bruxism, occlusion-related dysfunction',
  'Orofacial pain': 'chronic facial, jaw, or head pain diagnosis and management — may overlap with TMD but is broader',
  'Myofunctional Therapy': 'tongue posture, orofacial muscle function, airway and breathing-related therapy (e.g. tongue-tie, mouth breathing)',
  'Pathology': 'oral lesions, biopsies, and disease diagnosis — not pain or joint-function content',
  'General practice': 'broad, not tied to a specific specialty',
};

const QUESTION_LABELS = {
  career_stage: 'CAREER STAGE (who this episode speaks to)',
  interest: 'CLINICAL INTEREST',
  working_on: 'WHAT THEY\'RE WORKING ON',
};

async function fetchTaxonomy(db) {
  const { data } = await db.from('quiz_options').select('question_key, label').eq('active', true).order('sort_order');
  const byQuestion = {};
  (data || []).forEach(o => {
    byQuestion[o.question_key] = byQuestion[o.question_key] || [];
    byQuestion[o.question_key].push(o.label);
  });
  const all = new Set((data || []).map(o => o.label));
  return { byQuestion, validLabels: all };
}

function taxonomyPromptBlock(byQuestion) {
  return Object.entries(QUESTION_LABELS)
    .filter(([key]) => byQuestion[key]?.length)
    .map(([key, heading]) => `${heading}: ${byQuestion[key].join(', ')}`)
    .join('\n');
}

function definitionsBlock(byQuestion) {
  const present = new Set(Object.values(byQuestion).flat());
  const lines = Object.entries(TAG_DEFINITIONS).filter(([label]) => present.has(label));
  if (!lines.length) return '';
  return `\nDefinitions for easily-confused tags:\n${lines.map(([label, def]) => `- ${label}: ${def}`).join('\n')}`;
}

// Tags a single batch (<= AI_CHUNK_SIZE) of episodes in one AI call. Returns an
// array of tag arrays, parallel to `episodes`, or null on failure.
function plainText(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#\d+;/g, ' ').replace(/&[a-z]+;/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

async function tagChunk(episodes, taxonomy) {
  const list = episodes.map((e, i) =>
    `${i + 1}. "${e.title}" (show: ${e.show_name || 'unknown'}) — ${plainText(e.description).slice(0, DESC_CHARS) || '(no description)'}`
  ).join('\n');

  const prompt = `You are tagging podcast/video episodes for a dental content platform's recommendation engine.

Dentists take a short quiz and pick from these fixed tags. Your job: for each episode below, return ONLY the tags (from any of the groups) that this SPECIFIC episode is genuinely about, based on its title and description. Zero, one, or several tags per episode. Don't guess broadly — if the content doesn't clearly support a tag, leave it out.

${taxonomyPromptBlock(taxonomy.byQuestion)}
${definitionsBlock(taxonomy.byQuestion)}

Episodes:
${list}

Return ONLY a JSON array of exactly ${episodes.length} objects, in the same order, no markdown:
[{"tags": ["...", "..."]}, ...]`;

  let res;
  try {
    res = await fetch('https://api.perplexity.ai/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.PERPLEXITY_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'sonar', // plain classification, no web search needed — cheaper/faster than sonar-pro
        messages: [
          { role: 'system', content: 'You are a precise content classifier. Respond with ONLY a valid JSON array — no markdown, no prose.' },
          { role: 'user', content: prompt },
        ],
        temperature: 0.1,
      }),
      signal: AbortSignal.timeout(45000),
    });
  } catch (err) {
    console.error('[episode-tagger] fetch failed:', String(err.message || err));
    return null;
  }
  if (!res.ok) {
    console.error('[episode-tagger] Perplexity non-OK response:', res.status, (await res.text()).slice(0, 500));
    return null;
  }
  // Everything past this point is defensive: any unexpected shape in the AI
  // response must return null + a log line, never an uncaught rejection (a
  // rejected chunk promise silently drops its reason in Promise.allSettled).
  try {
    const data = await res.json();
    const raw = (data.choices?.[0]?.message?.content || '').trim();
    const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    let arr;
    try { arr = JSON.parse(cleaned); } catch { const m = cleaned.match(/\[[\s\S]*\]/); arr = m ? JSON.parse(m[0]) : null; }
    if (!Array.isArray(arr)) {
      console.error('[episode-tagger] could not parse model output as JSON array:', raw.slice(0, 500));
      return null;
    }
    if (arr.length !== episodes.length) {
      console.error(`[episode-tagger] length mismatch: expected ${episodes.length}, got ${arr.length}`);
      return null;
    }

    // Safety: only keep tags the model was actually given — never let a
    // hallucinated label slip into the taxonomy.
    return arr.map(item => (Array.isArray(item?.tags) ? item.tags : [])
      .filter(t => taxonomy.validLabels.has(t)));
  } catch (err) {
    console.error('[episode-tagger] unexpected error parsing response:', String(err.message || err));
    return null;
  }
}

// showId → specialty tags every episode of that show inherits (Endo Voices →
// Endodontics). Uses the show's own Specialty labels and the share of its
// already-tagged episodes (show_specialty_share, migration 0041). Best-effort:
// on any error the AI's tags + keyword rules still apply.
async function loadShowRules(db, episodes) {
  const ids = [...new Set(episodes.map(e => e.show_resource_id).filter(Boolean))];
  const out = new Map();
  if (!ids.length) return out;
  try {
    const [labelsRes, sharesRes] = await Promise.all([
      db.from('resources').select('id, specialty').in('id', ids),
      db.from('show_specialty_share').select('show_resource_id, tag, tagged, total').in('show_resource_id', ids),
    ]);
    if (labelsRes.error) throw new Error(labelsRes.error.message);
    if (sharesRes.error) throw new Error(sharesRes.error.message);
    const shares = groupShares(sharesRes.data);
    const labels = new Map((labelsRes.data || []).map(r => [r.id, r.specialty || []]));
    for (const id of ids) {
      const tags = inheritedTags({ labels: labels.get(id) || [], shares: shares.get(id) || [] });
      if (tags.length) out.set(id, tags);
    }
  } catch (err) {
    console.error('[episode-tagger] show rules unavailable:', String(err.message || err));
  }
  return out;
}

// Rebuild the per-show specialty summary (materialized view, migration 0041)
// after tags change. Best-effort, ~2-3 s; never throws.
export async function refreshShowSpecialtyShare() {
  try {
    const { error } = await getSupabaseAdmin().rpc('refresh_show_specialty_share');
    if (error) throw new Error(error.message);
    return true;
  } catch (err) {
    console.error('[episode-tagger] share refresh failed:', String(err.message || err));
    return false;
  }
}

// null = "couldn't count" (the exact count over 40k rows can time out while a
// backfill is writing). Never 0 on failure: callers stop when remaining hits
// 0, and a failed count read as 0 once ended a full re-tag after 2,000 of
// 40,000 episodes, with the admin panel showing "Fully tagged".
async function countUntagged(db) {
  const { count, error } = await db.from('episodes').select('id', { count: 'exact', head: true }).is('quiz_tagged_at', null);
  if (error || count == null) {
    console.error('[episode-tagger] untagged count failed:', error?.message || 'no count');
    return null;
  }
  return count;
}

// Claims and tags up to `claimSize` untagged episodes. `trigger` is logged to
// tagging_runs ('backfill' from the admin button, 'harvest' from the daily
// cron tagging new episodes). Safe to call concurrently or repeatedly — see
// module docblock for the concurrency guarantees.
// Perplexity refuses most of a burst of parallel calls (observed 2026-12-17:
// of 6 concurrent chunks only 1 came back OK, run after run), so chunks go
// through a small pool with one retry after a pause. Wall-clock per round is
// roughly (chunks / concurrency) × one call.
const CHUNK_CONCURRENCY = 2;
async function runPool(items, worker, concurrency) {
  const results = new Array(items.length);
  let next = 0;
  async function lane() {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      try { results[i] = { status: 'fulfilled', value: await worker(items[i], i) }; }
      catch (reason) { results[i] = { status: 'rejected', reason }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, lane));
  return results;
}
async function tagChunkWithRetry(chunk, taxonomy) {
  const first = await tagChunk(chunk, taxonomy);
  if (first) return first;
  await new Promise(r => setTimeout(r, 1500));
  return tagChunk(chunk, taxonomy);
}

export async function tagUntaggedEpisodes({ claimSize = 300, trigger = 'backfill' } = {}) {
  if (!process.env.PERPLEXITY_API_KEY) return { status: 'no_ai_key', tagged: 0, remaining: 0 };
  const db = getSupabaseAdmin();

  const taxonomy = await fetchTaxonomy(db);
  if (!taxonomy.validLabels.size) return { status: 'no_taxonomy', tagged: 0, remaining: 0 };

  const { data: claimed, error: claimErr } = await db.rpc('claim_untagged_episodes', { p_batch_size: claimSize });
  if (claimErr) throw new Error(claimErr.message);
  if (!claimed || !claimed.length) {
    const remaining = await countUntagged(db);
    return { status: 'ok', tagged: 0, attempted: 0, remaining, sample: [] };
  }

  const chunks = [];
  for (let i = 0; i < claimed.length; i += AI_CHUNK_SIZE) chunks.push(claimed.slice(i, i + AI_CHUNK_SIZE));

  // A small pool, not a full burst (see CHUNK_CONCURRENCY above).
  const [results, showRules] = await Promise.all([
    runPool(chunks, chunk => tagChunkWithRetry(chunk, taxonomy), CHUNK_CONCURRENCY),
    loadShowRules(db, claimed),
  ]);
  // Deterministic safety net on top of the AI's answer: unmistakable title
  // words (lib/specialty-rules.js) + the specialty of a dedicated show.
  const withRules = (ep, aiTags) => {
    const extra = [...keywordTags(ep.title), ...(showRules.get(ep.show_resource_id) || [])];
    return [...new Set([...(aiTags || []), ...extra])].filter(t => taxonomy.validLabels.has(t));
  };

  const nowIso = new Date().toISOString();
  let tagged = 0;
  const sample = [];
  for (let ci = 0; ci < chunks.length; ci++) {
    const chunk = chunks[ci];
    const res = results[ci];
    // On failure, do nothing — these episodes stay claimed until the 5-minute
    // claim window expires, then a later batch retries them automatically.
    if (res.status === 'rejected') {
      console.error('[episode-tagger] chunk promise rejected:', String(res.reason?.message || res.reason));
      continue;
    }
    if (!res.value) continue; // tagChunk already logged the specific reason

    // Plain per-row UPDATEs, not upsert() — episodes.id is a GENERATED ALWAYS
    // IDENTITY column, so any upsert() (which issues INSERT ... ON CONFLICT
    // under the hood) is rejected by Postgres outright, even though every one
    // of these rows already exists. Run concurrently since these are cheap
    // single-row updates by primary key.
    const rows = chunk.map((ep, idx) => ({ id: ep.id, quiz_tags: withRules(ep, res.value[idx]), quiz_tagged_at: nowIso }));
    const updateResults = await Promise.all(rows.map(r =>
      db.from('episodes').update({ quiz_tags: r.quiz_tags, quiz_tagged_at: r.quiz_tagged_at }).eq('id', r.id)
    ));
    updateResults.forEach((r, idx) => {
      if (r.error) {
        console.error('[episode-tagger] update failed for episode', rows[idx].id, ':', r.error.message);
        return;
      }
      tagged += 1;
      sample.push({ title: chunk[idx].title, show: chunk[idx].show_name, tags: rows[idx].quiz_tags });
    });
  }

  const remaining = await countUntagged(db);
  const summary = { tagged, attempted: claimed.length, remaining };
  try { await db.from('tagging_runs').insert({ trigger, tagged_count: tagged, remaining_count: remaining, sample: sample.slice(0, 8) }); } catch { /* logging is best-effort */ }

  return { status: 'ok', ...summary, sample: sample.slice(0, 8) };
}

// Read-only snapshot for the admin visibility panel: coverage + the most
// recently tagged episodes (a live "what the AI is doing" sample).
export async function getTaggingStatus() {
  const db = getSupabaseAdmin();
  const [totalRes, untaggedRes, lastRunRes, recentRes, newestTaggedRes, newestUntaggedRes] = await Promise.all([
    db.from('episodes').select('id', { count: 'exact', head: true }),
    // Count the UNtagged side: it has a partial index (episodes_untagged_idx)
    // and takes ~1.5 s; counting "not null" scans the whole table and timed
    // out under a running backfill. tagged = total − untagged below.
    db.from('episodes').select('id', { count: 'exact', head: true }).is('quiz_tagged_at', null),
    db.from('tagging_runs').select('ran_at, trigger, tagged_count, remaining_count').order('ran_at', { ascending: false }).limit(1),
    db.from('episodes').select('title, show_name, quiz_tags, quiz_tagged_at').not('quiz_tagged_at', 'is', null).order('quiz_tagged_at', { ascending: false }).limit(6),
    // Freshness check (QA F3): the newest episode that HAS tags vs the newest
    // that does not. When the second is days newer than the first, tagging is
    // behind and the specialty surfaces are showing stale episodes.
    db.from('episodes').select('published_at').not('quiz_tagged_at', 'is', null).not('published_at', 'is', null).lte('published_at', new Date().toISOString()).order('published_at', { ascending: false }).limit(1),
    db.from('episodes').select('published_at').is('quiz_tagged_at', null).not('published_at', 'is', null).lte('published_at', new Date().toISOString()).order('published_at', { ascending: false }).limit(1),
  ]);
  // A failed count is null ("unknown"), never 0 — see countUntagged.
  const total = totalRes.error ? null : totalRes.count ?? null;
  const untagged = untaggedRes.error ? null : untaggedRes.count ?? null;
  return {
    total,
    tagged: total == null || untagged == null ? null : Math.max(0, total - untagged),
    remaining: untagged,
    lastRun: (lastRunRes.data && lastRunRes.data[0]) || null,
    recentSample: recentRes.data || [],
    newestTaggedAt: newestTaggedRes.data?.[0]?.published_at || null,
    newestUntaggedAt: newestUntaggedRes.data?.[0]?.published_at || null,
  };
}
