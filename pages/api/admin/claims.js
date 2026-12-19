// Admin API for the "Claim Your Profile" review queue.
//   GET  → list claims (pending first), merged with the resource's Name/URL.
//   POST → { claimId, action: 'approve' | 'reject' }

import { getSupabaseAdmin } from '../../../lib/supabase-admin';
import { isAdminAuthenticated } from '../../../lib/admin-auth';
import { adminListResources } from '../../../lib/resources-db-admin';

async function resourceNames(ids) {
  ids = [...new Set(ids)].filter(id => /^rec[A-Za-z0-9]{14}$/.test(id));
  if (!ids.length) return {};
  try {
    const records = await adminListResources({ ids, select: 'id, name, url' });
    const map = {};
    records.forEach(r => { map[r.id] = { name: r.fields.Name || '(untitled)', url: r.fields.URL || '' }; });
    return map;
  } catch { return {}; }
}

export default async function handler(req, res) {
  if (!isAdminAuthenticated(req)) return res.status(401).json({ error: 'Unauthorized' });
  const db = getSupabaseAdmin();

  if (req.method === 'GET') {
    const { data, error } = await db.from('resource_claims')
      .select('id, user_id, resource_id, contact_email, claimant_name, claimant_role, message, status, created_at, reviewed_at')
      .order('status', { ascending: true }) // 'approved' < 'pending' < 'rejected' alphabetically — resorted client-side anyway
      .order('created_at', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });

    const ids = [...new Set((data || []).map(c => c.resource_id))];
    const names = await resourceNames(ids);
    const claims = (data || []).map(c => ({ ...c, resourceName: names[c.resource_id]?.name || c.resource_id, resourceUrl: names[c.resource_id]?.url || null }));
    return res.status(200).json({ claims });
  }

  if (req.method === 'POST') {
    const { claimId, action, note } = req.body || {};
    if (!claimId || !['approve', 'reject'].includes(action)) return res.status(400).json({ error: 'claimId and a valid action are required' });

    const { data: claim, error: fetchErr } = await db.from('resource_claims').select('*').eq('id', claimId).single();
    if (fetchErr || !claim) return res.status(404).json({ error: 'Claim not found' });

    const status = action === 'approve' ? 'approved' : 'rejected';
    if (action === 'approve') {
      // One approved owner per listing (QA F19): a second owner's content writes
      // are refused by RLS silently, so refuse the double approval here instead.
      const { data: other } = await db.from('resource_claims').select('id, claimant_name, contact_email, created_at')
        .eq('resource_id', claim.resource_id).eq('status', 'approved').neq('id', claimId).limit(1);
      if (other && other.length) {
        const o = other[0];
        return res.status(409).json({ error: `This listing already has an approved owner (claim #${o.id}, ${o.claimant_name || o.contact_email}, ${String(o.created_at).slice(0, 10)}). Reject that claim first if ownership should change.` });
      }
    }
    const patch = { status, reviewed_at: new Date().toISOString() };
    if (action === 'reject') patch.rejection_note = typeof note === 'string' && note.trim() ? note.trim().slice(0, 300) : null;   // shown to the owner on /my-resources (QA O14)
    const { error } = await db.from('resource_claims').update(patch).eq('id', claimId);
    if (error) return res.status(500).json({ error: error.message });

    const names = await resourceNames([claim.resource_id]);
    const resourceName = names[claim.resource_id]?.name || claim.resource_id;

    // Draft the owner email; the Claims tab shows it for Andrei to edit, then
    // sends it through the app (/api/admin/send-owner-email).
    const site = 'https://thedentalcommute.com';
    const hi = `Hi ${claim.claimant_name || 'there'},`;
    const email = action === 'approve'
      ? {
          to: claim.contact_email,
          subject: `You're approved to manage "${resourceName}" on The Dental Commute`,
          text: `${hi}\n\nGreat news — your claim on "${resourceName}" has been approved!\n\nYou can now edit the listing (description, links, logo, and more) and add a creator bio from your dashboard:\n${site}/my-resources\n\nA couple of things worth knowing:\n- Your score is never affected by claiming or editing your listing — it's computed independently from real activity data, and you can see exactly how on your dashboard.\n- Factual edits (like your URL or description) go through a quick review before they go live, just so we keep the directory accurate.\n\nThanks for being part of The Dental Commute!\n\nAndrei`,
        }
      : {
          to: claim.contact_email,
          subject: `About your claim on "${resourceName}"`,
          text: `${hi}\n\nThanks for reaching out about "${resourceName}" on The Dental Commute. I wasn't able to verify this claim yet — could you reply with a bit more detail (e.g. a link showing your connection to the show)?\n\nHappy to take another look.\n\nAndrei`,
        };

    return res.status(200).json({ status: 'ok', claim: { ...claim, status }, email });
  }

  return res.status(405).end();
}
