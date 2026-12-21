import test from 'node:test';
import assert from 'node:assert/strict';
import { heroDescription } from '../lib/hero-description.js';

test('hero description drops leading sponsor reads and promo codes', () => {
  const raw = 'ENDO HANDS-ON COURSE REGISTRATION SPONSOR: Garrison Dental Solutions. Use code 26PODCAST at https://www.garrisondental.com/ for 20% off. In this episode Dr. Lee walks through warm vertical compaction. We also cover file separation.';
  const out = heroDescription(raw);
  assert.equal(out.startsWith('In this episode'), true);
  assert.equal(/garrison|26PODCAST|https?:/i.test(out), false);
});

test('hero description keeps a plain description untouched (apart from length)', () => {
  const raw = 'What happens when your recare system stops sending reminders? Sandy explains how one practice found out.';
  assert.equal(heroDescription(raw), raw);
});

test('hero description never returns empty for an all-promo blurb', () => {
  const out = heroDescription('Sponsored by Acme. Visit https://acme.example for details.');
  assert.equal(out.length > 0, true);
});
