import { adminCreateResource, adminListResources } from '../../lib/resources-db-admin';
import { sendOwnerAlert, oneLine, ADMIN_URL } from '../../lib/notify';
import { verifyTurnstile, clientIp, hashIp } from '../../lib/turnstile';
import { tooMany, recordHit } from '../../lib/rate-limit';
import { normalizeUrl, normalizeFeedUrl, normalizeName } from '../../lib/dedupe-keys';
import { resolvePodcastFeed } from '../../lib/resolve-feed';

// QA F16 (2026-12): submissions used to accept duplicates silently (only the
// feed index caught them), store an unverified feed guess, and write the AI's
// invented sub-scores so an approved listing showed a made-up Final Score.
// Now: same-URL / same-name-and-type / same-verified-feed → 409 "already
// listed"; only a feed that really parses is stored; no scores are written
// (the Monday recompute and the judge fill them in); an optional email is kept
// in resources_private; 5 submissions per IP per day.
const DAILY_LIMIT = 5;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

const VALID_SPECIALTIES = ['General Dentistry','Endodontics','Orthodontics','Periodontics','Oral Surgery','Prosthodontics','Pediatric Dentistry','Oral Radiology','Dental Anesthesiology','Pain'];
const VALID_TOPICS      = ['Clinical','Technology','Leadership','Marketing','Finance & Investment','Practice Growth','Team & HR','Wellness'];
const VALID_TYPES       = ['Podcast','YouTube','Book','Course','Software','Community','Coaching','Mastermind','Other'];

async function analyzeUrl(url) {
  if (!process.env.PERPLEXITY_API_KEY) throw new Error('PERPLEXITY_API_KEY not set');

  const prompt = `A user has submitted this URL for a dental professional resource directory: ${url}

Visit the page and research this resource online. Then return a JSON object (no markdown, no code blocks, just raw JSON) with exactly these fields:

{
  "Name": "the resource's title",
  "Description": "1-2 sentences on what it is and why it's valuable to dental professionals",
  "Type": "one of: Podcast, YouTube, Book, Course, Software, Community, Coaching, Mastermind, Other — do NOT use 'Website'; if the resource is a coaching or consulting program use 'Coaching', if it's a mastermind group use 'Mastermind', if it's a CE platform use 'Course', if it's a dental community/forum use 'Community'",
  "Author": "author, host, or creator name (or empty string if unknown)",
  "RSSFeedURL": "the RSS feed URL if this is a podcast, otherwise empty string",
  "ImageURL": "a direct URL to the resource's cover art, book cover, channel avatar, or logo (or empty string if not found)",
  "Specialty": ["array of applicable dental specialties — must have at least one — from: General Dentistry, Endodontics, Orthodontics, Periodontics, Oral Surgery, Prosthodontics, Oral Radiology, Dental Anesthesiology, Pain — if relevant to all dentists include all that apply"],
  "Topic": ["array of applicable topics — must have at least one — from: Clinical, Technology, Leadership, Marketing, Finance & Investment, Practice Growth, Team & HR, Wellness"]
}

Return ONLY the raw JSON object, no other text.`;

  const res = await fetch('https://api.perplexity.ai/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.PERPLEXITY_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'sonar-pro',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
    }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`Perplexity error ${res.status}`);
  const data = await res.json();
  const text = data.choices?.[0]?.message?.content || '';

  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('AI did not return valid JSON');
  return JSON.parse(jsonMatch[0]);
}

// Every live (non-Archived, non-Rejected) resource with its comparison keys.
async function liveResources() {
  const records = await adminListResources({ select: 'id, name, url, type, status, rss_feed_url' });
  return records
    .filter(r => !['Archived', 'Rejected'].includes(r.fields.Status))
    .map(r => ({
      id: r.id, name: r.fields.Name || '', type: r.fields.Type || '', status: r.fields.Status || '',
      urlKey: normalizeUrl(r.fields.URL || ''),
      feedKey: r.fields['RSS Feed URL'] ? normalizeFeedUrl(r.fields['RSS Feed URL']) : '',
      nameKey: normalizeName(r.fields.Name || ''),
    }));
}

function alreadyListed(r) {
  const live = r.status === 'Published';
  return {
    error: live
      ? `Thanks! "${r.name}" is already on The Dental Commute.`
      : `Thanks! "${r.name}" is already waiting for review.`,
    existing: { id: r.id, name: r.name, url: live ? `/resource/${r.id}` : null },
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();

  const { url, turnstileToken, email } = req.body || {};
  if (!url || !turnstileToken) return res.status(400).json({ error: 'Missing url or verification token' });

  // Validate URL format
  try { new URL(url); } catch { return res.status(400).json({ error: 'Invalid URL' }); }
  const submitterEmail = typeof email === 'string' && EMAIL_RE.test(email.trim()) ? email.trim().slice(0, 200) : null;

  // Verify Turnstile CAPTCHA (fail closed, with a timeout)
  const ip = clientIp(req);
  const valid = await verifyTurnstile(turnstileToken, ip);
  if (!valid) return res.status(400).json({ error: 'Human verification failed. Please try again.' });

  // A handful of suggestions a day per connection is plenty.
  const ipKey = hashIp(ip);
  if (await tooMany('submit', ipKey, DAILY_LIMIT, 24 * 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'You have suggested quite a few resources today — thank you! Please come back tomorrow for more.' });
  }

  // Already listed by URL? Cheap check before the (slow, paid) AI call.
  const live = await liveResources();
  const urlKey = normalizeUrl(url);
  const byUrl = live.find(r => r.urlKey && (r.urlKey === urlKey || r.feedKey === normalizeFeedUrl(url)));
  if (byUrl) return res.status(409).json(alreadyListed(byUrl));

  // Analyze the URL with AI
  let parsed;
  try {
    parsed = await analyzeUrl(url);
  } catch (e) {
    return res.status(500).json({ error: `Could not analyze this URL: ${e.message}` });
  }

  // Sanitize specialty and topic arrays against valid values
  const specialty = Array.isArray(parsed.Specialty)
    ? parsed.Specialty.filter(s => VALID_SPECIALTIES.includes(s))
    : [];
  const topic = Array.isArray(parsed.Topic)
    ? parsed.Topic.filter(t => VALID_TOPICS.includes(t))
    : [];

  // Fallbacks
  const finalSpecialty = specialty.length ? specialty : ['General Dentistry'];
  const finalTopic     = topic.length     ? topic     : ['Clinical'];

  // Normalize Type — map common AI variants, then clamp to valid list
  const typeMap = {
    'YouTube Channel': 'YouTube',
    'CE Website': 'Course',
    'CE Platform': 'Course',
    'Website': 'Other',
    'Consulting': 'Coaching',
    'Consulting Firm': 'Coaching',
    'Mentor': 'Coaching',
    'Mentorship': 'Coaching',
    'Mastermind Group': 'Mastermind',
  };
  const rawType = parsed.Type || 'Other';
  const mappedType = typeMap[rawType] || rawType;
  const finalType = VALID_TYPES.includes(mappedType) ? mappedType : 'Other';

  const name = parsed.Name || url;

  // Same show/book under another address? Names compare only within a type.
  const nameKey = normalizeName(name);
  const byName = live.find(r => r.type === finalType && r.nameKey && r.nameKey === nameKey);
  if (byName) return res.status(409).json(alreadyListed(byName));

  // Podcasts: store only a feed that really fetches and parses; and if that
  // feed is already here under a different name or URL, it is the same show.
  let feedUrl = null;
  if (finalType === 'Podcast') {
    try {
      const hit = await resolvePodcastFeed({ name, url, hintFeed: parsed.RSSFeedURL || null });
      feedUrl = hit?.feedUrl || null;
    } catch { feedUrl = null; }
    if (feedUrl) {
      const fk = normalizeFeedUrl(feedUrl);
      const byFeed = live.find(r => r.feedKey && r.feedKey === fk);
      if (byFeed) return res.status(409).json(alreadyListed(byFeed));
    }
  }

  // Write the draft. No scores: the engine computes them from real signals.
  const fields = {
    Name:        name,
    URL:         url,
    Description: parsed.Description || '',
    Type:        finalType,
    'Host or Author': parsed.Author || '',
    ...(feedUrl ? { 'RSS Feed URL': feedUrl } : {}),
    ...(parsed.ImageURL ? { 'Auto Image URL': parsed.ImageURL } : {}),   // a machine guess belongs in the auto box, not the human slot
    Specialty:   finalSpecialty,
    Topic:       finalTopic,
    Source:      'User Submission',
    Status:      'Draft',
    'Submission Status': 'Pending',
    ...(submitterEmail ? { 'Submitter Email': submitterEmail } : {}),
  };

  try {
    await adminCreateResource(fields);
    await recordHit('submit', ipKey);
  } catch (e) {
    // Same RSS feed as a live listing (DB rule 0022) — it's already here.
    if (e.code === 'DUPLICATE_FEED') {
      return res.status(409).json({ error: 'Thanks! This one is already on The Dental Commute (or already waiting for review).' });
    }
    return res.status(500).json({ error: `Failed to save submission: ${e.message}` });
  }

  // Tell Andrei (never fails the submission — sendOwnerAlert swallows errors).
  await sendOwnerAlert({
    subject: `New submission: ${oneLine(fields.Name)}`,
    text: [
      `A visitor suggested a new resource for The Dental Commute.`,
      '',
      `Name: ${oneLine(fields.Name)}`,
      `Type: ${finalType}`,
      `URL:  ${oneLine(url, 500)}`,
      `Description: ${oneLine(fields.Description, 600) || '(none)'}`,
      ...(feedUrl ? [`Feed: ${oneLine(feedUrl, 300)} (verified)`] : (finalType === 'Podcast' ? ['Feed: none found — the harvester will keep looking after approval'] : [])),
      ...(submitterEmail ? [`Submitter email: ${oneLine(submitterEmail, 200)} (kept private)`] : []),
      '',
      `Approve or reject it in Admin → Submissions: ${ADMIN_URL}`,
    ].join('\n'),
  });

  return res.status(200).json({ ok: true, name: fields.Name, type: finalType });
}
