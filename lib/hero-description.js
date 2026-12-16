// Hero description for "Today's commute" (QA F11). Dependency-free so it can be
// unit-tested; lib/featured-episode.js uses it.
import { cleanEpisodeDescription } from './clean-description.js';

function stripHtml(str) {
  return (str || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&#\d+;/g, '').replace(/&[a-z]+;/g, '')
    .replace(/\s+/g, ' ').trim();
}

// Cut at a sentence or word boundary so the card never ends mid-word.
export function clip(text, max) {
  if (!text || text.length <= max) return text || '';
  const head = text.slice(0, max);
  const sentence = head.lastIndexOf('. ');
  if (sentence > max * 0.6) return head.slice(0, sentence + 1);
  const space = head.lastIndexOf(' ');
  return `${head.slice(0, space > 0 ? space : max).trimEnd()}…`;
}

// The hero description must answer "what is this about?" (QA F11). Feeds often
// open with sponsor reads, promo codes and links; drop such sentences from the
// front until a plain sentence appears (never from the middle, where a link can
// be part of the content). Falls back to the cleaned text if everything looked
// promotional, so the card is never blank.
const PROMO = /https?:\/\/|www\.|\b(sponsor(ed|s)?|promo|discount|use code|coupon|register (now|today|at)|registration|\d{3}[-.]\d{3}[-.]\d{4})\b|[A-Z0-9]{2,}PODCAST\b/i;
export function heroDescription(raw, max = 460) {
  const text = cleanEpisodeDescription(stripHtml(raw));
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/);
  let i = 0;
  while (i < sentences.length - 1 && PROMO.test(sentences[i])) i += 1;
  const kept = sentences.slice(i).join(' ').trim();
  return clip(kept && !(sentences.length === 1 && PROMO.test(kept) && kept.length < 80) ? kept : text, max);
}

