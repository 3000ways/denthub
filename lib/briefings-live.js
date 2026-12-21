// ─── Journal Briefings master switch ─────────────────────────────────────────
// Owner decision 2026-12-15: the TDC Podcast / Journal Briefings are PAUSED.
// Nobody was listening yet and every render costs Soniox + Perplexity money,
// so the public side is hidden and the schedules are off until we come back.
//
// Flip this to `true` (and restore the schedules noted below) to bring it back:
//   - .github/workflows/render-briefings.yml  → re-add the Monday `schedule:`
//   - vercel.json                             → re-add the /api/cron/journals-harvest entry
//   - admin TDC Podcast tab                   → un-pause the show, re-publish episodes
// While false: /journals, /journals/<show>, /journals/policy and /briefing/<id>
// answer 404, the RSS feed answers 404, /api/briefings/latest returns no shows
// (so the home row stays hidden). The admin tab keeps working for drafting
// and listening, so nothing is lost. Dependency-free on purpose.
export const BRIEFINGS_LIVE = false;
