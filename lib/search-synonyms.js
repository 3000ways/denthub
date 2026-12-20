// Dental synonyms for episode search — pure, unit-tested (tests/search-synonyms.test.js).
//
// Postgres full-text search only knows English word endings ("implants" =
// "implant"); it has no idea that "RCT" means "root canal" or that "CBCT" is
// "cone beam". expandQuery() turns the visitor's query into a few alternative
// phrasings that search_episodes() also matches (ranked a little below a match
// on the visitor's own words).
//
// Each group lists interchangeable phrases. Keep phrases lowercase; multi-word
// phrases are matched as whole phrases.
export const SYNONYM_GROUPS = [
  ['root canal', 'rct', 'endodontic treatment'],
  ['endo', 'endodontics'],
  ['re-rct', 'retreatment'],
  ['vpt', 'vital pulp therapy'],
  ['pulp cap', 'pulp capping'],
  ['mta', 'mineral trioxide aggregate', 'bioceramic'],
  ['ortho', 'orthodontics'],
  ['clear aligners', 'invisalign', 'aligner therapy'],
  ['perio', 'periodontics', 'periodontal'],
  ['srp', 'scaling and root planing', 'deep cleaning'],
  ['oral surgery', 'oms', 'maxillofacial surgery'],
  ['wisdom teeth', 'third molars'],
  ['peds', 'pedo', 'pediatric dentistry', 'paediatric dentistry'],
  ['sdf', 'silver diamine fluoride'],
  ['prostho', 'prosthodontics'],
  ['all on 4', 'all-on-4', 'full arch'],
  ['cbct', 'cone beam'],
  ['tmj', 'tmd', 'temporomandibular'],
  ['sleep apnea', 'sleep apnoea', 'osa'],
  ['prf', 'platelet rich fibrin'],
  ['ai', 'artificial intelligence'],
  ['dso', 'dental service organization', 'group practice'],
  ['ce', 'continuing education'],
  ['rdh', 'hygienist', 'dental hygiene'],
  ['ppo', 'insurance'],
];

const MAX_ALTS = 6;

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Whole-phrase match: not inside another word ("ce" must not hit "practice").
function phraseRe(phrase) {
  return new RegExp(`(^|[^a-z0-9])${escapeRe(phrase)}(?=$|[^a-z0-9])`, 'i');
}

// Returns alternative query strings (never the original), at most MAX_ALTS.
export function expandQuery(q) {
  const query = String(q || '').trim();
  if (query.length < 2) return [];
  const alts = [];
  const seen = new Set([query.toLowerCase()]);
  for (const group of SYNONYM_GROUPS) {
    const hit = group.find(p => phraseRe(p).test(query));
    if (!hit) continue;
    for (const other of group) {
      if (other === hit) continue;
      const alt = query.replace(phraseRe(hit), (_m, pre) => `${pre}${other}`);
      const key = alt.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      alts.push(alt);
      if (alts.length >= MAX_ALTS) return alts;
    }
  }
  return alts;
}
