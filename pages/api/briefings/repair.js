// Journal Briefings — self-heal: re-create the episodes row of any published
// briefing that lost it, so every published episode is playable on the site.
// Run by the render job at the start of every run and by the admin's "Repair
// missing episodes" button. Guard: CRON_SECRET or admin cookie (same as draft).
import { getSupabaseAdmin } from '../../../lib/supabase-admin';
import { repairMissingEpisodes } from './publish';
import { authorized } from './draft';

export default async function handler(req, res) {
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const repaired = await repairMissingEpisodes(getSupabaseAdmin());
    return res.status(200).json({ ok: true, repaired });
  } catch (err) {
    console.error('[briefings/repair] error:', err.message);
    return res.status(500).json({ error: String(err.message || err) });
  }
}
