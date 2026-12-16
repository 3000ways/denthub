// Admin API for reviewing owner-submitted factual corrections (Name, URL,
// Description, Image URL, Host or Author, RSS Feed URL).
//   GET  → list proposals (pending first), merged with the resource's Name.
//   POST → { proposalId, action: 'approve' | 'reject' }
//          approve applies the changes to the resource; reject just marks status.

import { getSupabaseAdmin } from '../../../lib/supabase-admin';
import { isAdminAuthenticated } from '../../../lib/admin-auth';
import { adminListResources, adminUpdateResource, adminGetResource } from '../../../lib/resources-db-admin';

// The six factual fields an owner may propose (QA F15). The database CHECK
// (migration 0036) enforces the same list; this is the readable error.
const ALLOWED = new Set(['Name', 'URL', 'Description', 'Image URL', 'Host or Author', 'RSS Feed URL']);

async function resourceNames(ids) {
  ids = [...new Set(ids)].filter(id => /^rec[A-Za-z0-9]{14}$/.test(id));
  if (!ids.length) return {};
  try {
    const records = await adminListResources({ ids, select: 'id, name' });
    const map = {};
    records.forEach(r => { map[r.id] = r.fields.Name || '(untitled)'; });
    return map;
  } catch { return {}; }
}

export default async function handler(req, res) {
  if (!isAdminAuthenticated(req)) return res.status(401).json({ error: 'Unauthorized' });
  const db = getSupabaseAdmin();

  if (req.method === 'GET') {
    const { data, error } = await db.from('resource_edit_proposals')
      .select('id, user_id, resource_id, changes, status, created_at')
      .order('status', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });

    const ids = [...new Set((data || []).map(p => p.resource_id))];
    const names = await resourceNames(ids);
    const proposals = (data || []).map(p => ({ ...p, resourceName: names[p.resource_id] || p.resource_id }));
    return res.status(200).json({ proposals });
  }

  if (req.method === 'POST') {
    const { proposalId, action } = req.body || {};
    if (!proposalId || !['approve', 'reject'].includes(action)) return res.status(400).json({ error: 'proposalId and a valid action are required' });

    const { data: proposal, error: fetchErr } = await db.from('resource_edit_proposals').select('*').eq('id', proposalId).single();
    if (fetchErr || !proposal) return res.status(404).json({ error: 'Proposal not found' });

    if (proposal.status !== 'pending') return res.status(409).json({ error: `This proposal was already ${proposal.status}.` });

    let stale = [];
    if (action === 'approve') {
      const keys = Object.keys(proposal.changes || {});
      const bad = keys.filter(k => !ALLOWED.has(k));
      if (bad.length) return res.status(400).json({ error: `Proposal touches fields owners may not edit: ${bad.join(', ')}. Reject it.` });
      const fields = {};
      for (const key of keys) fields[key] = (proposal.changes[key] || {}).new ?? null;
      try {
        // Warn when the live value moved since the owner proposed (someone else edited it meanwhile).
        const live = await adminGetResource(proposal.resource_id, { select: 'id, name, url, description, image_url, host_or_author, rss_feed_url' });
        stale = keys.filter(k => live && (live.fields[k] || '') !== ((proposal.changes[k] || {}).old || ''));
        await adminUpdateResource(proposal.resource_id, fields);
      } catch (e) {
        return res.status(500).json({ error: `Applying proposal failed: ${e.message}` });
      }
    }

    const status = action === 'approve' ? 'approved' : 'rejected';
    const { error } = await db.from('resource_edit_proposals').update({ status, reviewed_at: new Date().toISOString() }).eq('id', proposalId);
    if (error) return res.status(500).json({ error: error.message });

    return res.status(200).json({ status: 'ok', proposal: { ...proposal, status }, stale });
  }

  return res.status(405).end();
}
