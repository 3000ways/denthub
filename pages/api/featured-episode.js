// "Today's commute" — JSON for the home hero when a specialty pick is active
// (the global pick is server-rendered by pages/index.js). Logic lives in
// lib/featured-episode.js. Edge-cached 1 h per pick.
import { buildFeatured } from '../../lib/featured-episode';
import { findPick } from '../../lib/specialties';
import { setCdnCache } from '../../lib/cdn-cache';

const cache = new Map(); // pickKey → { data, at }
const TTL   = 60 * 60 * 1000;

export default async function handler(req, res) {
  const pickKey = findPick(req.query.specialty) ? req.query.specialty : '';
  const hit = cache.get(pickKey);
  if (hit && Date.now() - hit.at < TTL) {
    setCdnCache(res, 3600, { ageMs: Date.now() - hit.at });
    res.setHeader('X-Cache', 'HIT');
    return res.status(200).json(hit.data);
  }
  try {
    const data = await buildFeatured(pickKey);
    if (!data) {
      setCdnCache(res, 60, { staleSec: 60 });
      return res.status(200).json({ episode: null, upNext: [], pick: null });
    }
    cache.set(pickKey, { data, at: Date.now() });
    setCdnCache(res, 3600);
    res.setHeader('X-Cache', 'MISS');
    return res.status(200).json(data);
  } catch (err) {
    console.error('[featured-episode] error:', err.message);
    setCdnCache(res, 60, { staleSec: 60 });
    return res.status(200).json({ episode: null, upNext: [], pick: null, error: 'unavailable' });
  }
}
