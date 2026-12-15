import { registerEpisodeFromFeed } from '../../lib/harvester';

// Registers one episode in the archive and returns its Supabase id. Called
// client-side when a visitor presses Play on an episode the nightly harvest has
// not stored yet, so progress tracking and saving work at once.
//
// Hardened 2026-12 (QA finding F1): the browser only names the episode — the
// show id plus its guid and/or audio URL. The row is written from the show's
// OWN RSS feed (title, description, audio, artwork, date, duration), and only
// when that episode really is in the feed. Previously any POST could place any
// audio under any show's name. Clients already cope with a non-200 reply by
// playing without an archive id.

const REC_ID = /^rec[A-Za-z0-9]{5,40}$/;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = req.body || {};
  const showId = typeof body.show_resource_id === 'string' ? body.show_resource_id.trim() : '';
  const guid = typeof body.guid === 'string' ? body.guid.trim().slice(0, 1000) : '';
  const audioUrl = typeof body.audio_url === 'string' ? body.audio_url.trim().slice(0, 2000) : '';

  if (!REC_ID.test(showId) || (!guid && !audioUrl)) {
    return res.status(400).json({ error: 'show_resource_id and a guid or audio_url are required' });
  }
  if (audioUrl && !/^https?:\/\//i.test(audioUrl)) return res.status(400).json({ error: 'audio_url must be http(s)' });

  try {
    const id = await registerEpisodeFromFeed(showId, { guid: guid || null, audioUrl: audioUrl || null });
    if (!id) return res.status(404).json({ error: "Episode not found in this show's feed" });
    return res.status(200).json({ id });
  } catch (err) {
    console.error('[upsert-episode]', err.message);
    return res.status(502).json({ error: "Could not read the show's feed right now" });
  }
}
