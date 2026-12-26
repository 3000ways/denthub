// Pure planning helpers for the episode harvester (no I/O, unit-tested in
// tests/harvest-plan.test.js). Kept out of lib/harvester.js so the tests can
// import them without a Supabase client.

// Which of a feed's episodes are worth writing on a refresh.
//
// Most podcast feeds have no pagination: the "first page" IS the whole
// catalog, 1,000+ items for a long-running show. Re-upserting all of it every
// day is what made the harvest slow and, on the biggest shows, blow the
// database's 8-second statement limit. So an already-seeded show only writes:
//   - episodes whose guid we do not hold yet (new, or re-issued), plus
//   - the newest `recentWindow` episodes (so edits to a fresh episode's title,
//     description or audio URL still land).
// A never-seeded show (no existing guids) writes everything. Feed order is
// preserved in the result.
export function selectEpisodesToWrite(episodes, existingGuids, recentWindow = 40) {
  const list = Array.isArray(episodes) ? episodes : [];
  if (!existingGuids || existingGuids.size === 0) return list.slice();

  const stamp = ep => {
    const t = ep.published_at ? Date.parse(ep.published_at) : NaN;
    return Number.isFinite(t) ? t : -Infinity; // undated items sort as oldest
  };
  const newestFirst = list
    .map((ep, i) => ({ ep, i }))
    .sort((a, b) => stamp(b.ep) - stamp(a.ep) || a.i - b.i); // tie → feed order
  const recent = new Set(newestFirst.slice(0, Math.max(0, recentWindow)).map(x => x.ep.guid));

  return list.filter(ep => recent.has(ep.guid) || !existingGuids.has(ep.guid));
}

// Split an array into consecutive slices of at most `size`.
export function chunk(arr, size) {
  const out = [];
  const n = Math.max(1, size | 0);
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// Run `worker` over `items` with at most `concurrency` in flight. Each lane
// checks `shouldStop()` before taking the next item, so a time budget is
// honoured without abandoning work already started. A worker that throws does
// not kill its lane: the error is collected and the lane moves on.
// Returns { started, errors }.
export async function runPool(items, concurrency, worker, shouldStop = () => false) {
  const list = Array.isArray(items) ? items : [];
  const lanesWanted = Math.max(1, Math.min(concurrency | 0 || 1, list.length || 1));
  let next = 0;
  const errors = [];
  const lane = async () => {
    while (next < list.length && !shouldStop()) {
      const item = list[next++];
      try { await worker(item); } catch (err) { errors.push(err); }
    }
  };
  await Promise.all(Array.from({ length: lanesWanted }, lane));
  return { started: next, errors };
}
