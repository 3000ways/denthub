// Deterministic specialty rules — pure, no I/O, unit-tested (tests/specialty-rules.test.js).
//
// The AI tagger (lib/episode-tagger.js) misses obvious cases ("Pulp Therapy and
// Perforations with Modern MTA" came back Pediatric + Prosthodontics, most Endo
// Voices episodes had no Endodontics tag). These rules are the safety net that
// runs alongside it, and the home page uses them to keep another specialty's
// shows out of a visitor's "I'm a…" view:
//
//   keywordTags(title)        — unmistakable title words → specialty tags
//   inheritedTags(show)       — a dedicated specialty show hands its specialty
//                               to every episode (Endo Voices → Endodontics)
//   isOffSpecialtyShow(...)   — "this is an orthodontics show" for an
//                               endodontist's home page (OrthoPreneurs)
//
// Tags are the quiz_options `interest` labels, exactly as stored in quiz_tags.

// Clinical specialties a show can be "dedicated" to. Prosthodontics is left out
// on purpose: the AI uses it as a catch-all for any restorative episode (Dental
// Digest, a general show, is 52% "Prosthodontics"), so a share-based rule would
// wrongly treat general shows as prostho shows.
export const DEDICATED_TAGS = ['Endodontics', 'Orthodontics', 'Periodontics', 'Oral surgery', 'Pediatric'];

// resources.specialty label → episode tag
export const RESOURCE_SPECIALTY_TO_TAG = {
  'Endodontics': 'Endodontics',
  'Orthodontics': 'Orthodontics',
  'Periodontics': 'Periodontics',
  'Oral Surgery': 'Oral surgery',
  'Pediatric Dentistry': 'Pediatric',
  'Prosthodontics': 'Prosthodontics',
  'General Dentistry': 'General practice',
};

// Title-only on purpose: descriptions carry sponsor reads ("…brought to you by
// Endodontic Practice Partners") that would mislabel unrelated episodes.
// Each pattern must be unmistakable on its own.
const KEYWORD_RULES = [
  ['Endodontics', [
    /\bendodont/i, /\bendo\b/i, /\broot canals?\b/i, /\brcts?\b/i, /\bre-?rcts?\b/i,
    /\bpulp(al|itis|otom(y|ies)|ectom(y|ies)| cap(ping)?| therapy| necrosis)?\b/i,
    /\bapicoectom/i, /\bapical\b/i, /\bperiapical\b/i, /\bretreatments?\b/i,
    /\bgutta[- ]percha\b/i, /\bobturat/i, /\bMTA\b/, /\bbioceramic/i,
    /\bcracked (tooth|teeth)\b/i, /\bcanal (shaping|irrigation)\b/i,
  ]],
  ['Orthodontics', [
    /\borthodont/i, /\bortho\b/i, /\baligners?\b/i, /\binvisalign\b/i, /\bbraces\b/i,
    /\bmalocclusion/i,
  ]],
  ['Periodontics', [
    /\bperiodont/i, /\bperio\b/i, /\bperi-?implantitis\b/i, /\bgingival grafts?\b/i,
    /\bgum grafts?\b/i, /\bscaling and root planing\b/i, /\bgingivitis\b/i, /\bgum disease\b/i,
    /\bcrown lengthening\b/i,
  ]],
  ['Oral surgery', [
    /\boral (and maxillofacial )?surg/i, /\bmaxillofacial\b/i, /\bthird molars?\b/i,
    /\bwisdom teeth\b/i, /\bsinus (lift|augmentation)\b/i, /\borthognathic\b/i,
    /\bsocket preservation\b/i, /\bbone grafts?\b/i, /\bIV sedation\b/i, /\bOMS\b/,
  ]],
  ['Pediatric', [
    /\bp(a)?ediatric(?!ian)/i, /\bpedo\b/i, /\bchildren'?s (teeth|dentistry|oral health)\b/i,
    /\bkids'? (teeth|dentistry)\b/i, /\bprimary teeth\b/i, /\bbaby teeth\b/i,
    /\bhall (crowns?|technique)\b/i, /\bsilver diamine\b/i, /\bSDF\b/,
  ]],
  ['Prosthodontics', [
    /\bprosthodont/i, /\bdentures?\b/i, /\bfull[- ]arch\b/i, /\ball[- ]on[- ](4|four|x)\b/i,
    /\boverdentures?\b/i,
  ]],
  ['Dental Hygiene', [/\bhygienists?\b/i, /\bRDH\b/, /\bdental hygiene\b/i]],
];

export function keywordTags(title) {
  const t = String(title || '');
  if (!t) return [];
  return KEYWORD_RULES.filter(([, patterns]) => patterns.some(p => p.test(t))).map(([tag]) => tag);
}

// share rows: [{ tag, tagged, total }] for ONE show (from show_specialty_share)
// labels: resources.specialty array for that show
const MIN_EPISODES = 10;
const INHERIT_SHARE = 0.6;

export function inheritedTags({ labels = [], shares = [] } = {}) {
  const out = new Set();
  // 1. Labels: a show labelled only with dedicated specialties (no "General
  //    Dentistry") is a specialty show — Endo Voices, EFP Perio Talks.
  const mapped = (labels || []).map(l => RESOURCE_SPECIALTY_TO_TAG[l]).filter(Boolean);
  if (mapped.length && !mapped.includes('General practice')) {
    mapped.filter(t => DEDICATED_TAGS.includes(t)).forEach(t => out.add(t));
  }
  // 2. Its own episodes: ≥60% already about one specialty → the show is about
  //    it (Hotel Calcification is labelled General + Endo but is 70% endo).
  for (const s of shares || []) {
    if (!DEDICATED_TAGS.includes(s.tag)) continue;
    if ((s.total || 0) >= MIN_EPISODES && s.tagged / s.total >= INHERIT_SHARE) out.add(s.tag);
  }
  return [...out];
}

// Is this show clearly about a DIFFERENT specialty than the visitor picked?
// Used to keep OrthoPreneurs off an endodontist's home page. Only dedicated
// specialties count (see DEDICATED_TAGS), and a show with a real share of the
// visitor's own specialty is never excluded.
const OFF_SHARE = 0.5;
const OWN_SHARE_KEEP = 0.1;

export function isOffSpecialtyShow(shares, pickTag) {
  if (!pickTag || !Array.isArray(shares) || !shares.length) return false;
  const total = Math.max(0, ...shares.map(s => s.total || 0));
  if (total < MIN_EPISODES) return false;
  const share = tag => {
    const row = shares.find(s => s.tag === tag);
    return row && row.total ? row.tagged / row.total : 0;
  };
  if (share(pickTag) >= OWN_SHARE_KEEP) return false;
  return DEDICATED_TAGS.some(t => t !== pickTag && share(t) >= OFF_SHARE);
}

// Group show_specialty_share rows by show id.
export function groupShares(rows) {
  const by = new Map();
  for (const r of rows || []) {
    if (!by.has(r.show_resource_id)) by.set(r.show_resource_id, []);
    by.get(r.show_resource_id).push({ tag: r.tag, tagged: r.tagged, total: r.total });
  }
  return by;
}
