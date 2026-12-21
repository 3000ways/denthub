// Read-only lookup for the creator editor: the resource's current editable
// field values plus its live scores and the AI judge's rationale, so an owner
// can see exactly why their score is what it is. This mirrors what's already
// public on the resource page (Name/URL/Description/Image/scores) plus Score
// Rationale (not shown publicly elsewhere, but not sensitive — it's the
// evidence behind a score for a public listing).

import { adminGetResource } from '../../../lib/resources-db-admin';
import { getSupabaseAdmin } from '../../../lib/supabase-admin';

// Who is asking? A signed-in visitor sends their Supabase token (lib/auth-headers.js).
// Returns the user's claim status on this resource ('approved' | 'pending' | 'rejected'), or null.
async function claimStatusFor(req, resourceId) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  try {
    const admin = getSupabaseAdmin();
    const { data: { user } = {} } = await admin.auth.getUser(token);
    if (!user) return null;
    const { data } = await admin.from('resource_claims').select('status').eq('resource_id', resourceId).eq('user_id', user.id).order('created_at', { ascending: false }).limit(1);
    return data && data[0] ? data[0].status : null;
  } catch { return null; }
}

export default async function handler(req, res) {
  const { id } = req.query;
  if (!id) return res.status(400).json({ error: 'id required' });

  let record;
  try {
    record = await adminGetResource(id);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
  if (!record) return res.status(404).json({ error: 'Resource not found' });
  const f = record.fields || {};

  // QA O11: this used to hand Draft/Rejected/Archived listings (and the judge's
  // rationale) to anyone who guessed an id. Unpublished listings and the
  // rationale now go only to someone with a claim on the resource.
  const claim = await claimStatusFor(req, id);
  if (f.Status !== 'Published' && !claim) return res.status(404).json({ error: 'Resource not found' });
  const showRationale = claim === 'approved';

  return res.status(200).json({
    id: record.id,
    Name: f.Name || '',
    Type: f.Type || '',
    URL: f.URL || '',
    Description: f.Description || '',
    'Image URL': f['Image URL'] || '',
    'Host or Author': f['Host or Author'] || '',
    'RSS Feed URL': f['RSS Feed URL'] || '',
    scores: {
      expert: f['Expert Score'] ?? null,
      community: f['Community Score'] ?? null,
      popularity: f['Popularity Score'] ?? null,
      recency: f['Recency Score'] ?? null,
      clinicalDepth: f['Clinical Depth Score'] ?? null,
      final: f['Final Score'] ?? null,
    },
    scoreRationale: showRationale ? String(f['Score Rationale'] || '').replace(/\s+([.,;:!?])/g, '$1').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim() : '',
    lastJudged: f['Last Judged'] || null,
  });
}
