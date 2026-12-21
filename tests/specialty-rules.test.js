// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { keywordTags, inheritedTags, isOffSpecialtyShow, groupShares } from '../lib/specialty-rules.js';
import { expandQuery } from '../lib/search-synonyms.js';

test('keywordTags: catches the endo episodes the AI missed', () => {
  assert.deepEqual(keywordTags('Ep. 770 - Mastering Pulp Therapy and Perforations with Modern MTA'), ['Endodontics']);
  assert.ok(keywordTags('Removing Gutta Percha and Re-RCTs with Dr Sam Johnson').includes('Endodontics'));
  assert.ok(keywordTags('Surgery Versus Non Surgical Endodontic Retreatment').includes('Endodontics'));
  assert.ok(keywordTags('27. Root Canals, Hormones, and the Symptoms').includes('Endodontics'));
  assert.ok(keywordTags('Diagnosing the cracked tooth').includes('Endodontics'));
});

test('keywordTags: tags other specialties and can tag several', () => {
  assert.deepEqual(keywordTags('Clear aligners for the GP'), ['Orthodontics']);
  assert.deepEqual(keywordTags('Managing peri-implantitis'), ['Periodontics']);
  assert.deepEqual(keywordTags('Third molars: when to refer'), ['Oral surgery']);
  assert.deepEqual(keywordTags('Hall crowns in primary teeth'), ['Pediatric']);
  assert.deepEqual(keywordTags('Pulpotomy in primary teeth').sort(), ['Endodontics', 'Pediatric']);
  assert.deepEqual(keywordTags('Full-arch implant dentistry'), ['Prosthodontics']);
});

test('keywordTags: stays quiet on look-alikes', () => {
  assert.deepEqual(keywordTags('Team retreat: building culture'), []);
  assert.deepEqual(keywordTags('Class II composite tips'), []);
  assert.deepEqual(keywordTags('Marketing your practice in 2026'), []);
  assert.deepEqual(keywordTags('Endowment funds for dentists'), []);
  assert.deepEqual(keywordTags('Orthopedic surgery and your back'), []);
  assert.deepEqual(keywordTags('MtoM #299: $1.4 Million Net Worth as a Pediatrician'), []);
  assert.deepEqual(keywordTags(''), []);
  assert.deepEqual(keywordTags(null), []);
});

test('inheritedTags: specialty-only labels pass down', () => {
  assert.deepEqual(inheritedTags({ labels: ['Endodontics'] }), ['Endodontics']);
  assert.deepEqual(inheritedTags({ labels: ['Periodontics', 'Oral Surgery'] }).sort(), ['Oral surgery', 'Periodontics']);
});

test('inheritedTags: a General Dentistry label blocks label inheritance, share can still win', () => {
  assert.deepEqual(inheritedTags({ labels: ['Endodontics', 'General Dentistry'] }), []);
  // Hotel Calcification: labelled General + Endo, but 70% of episodes are endo
  assert.deepEqual(inheritedTags({
    labels: ['Endodontics', 'General Dentistry'],
    shares: [{ tag: 'Endodontics', tagged: 35, total: 50 }],
  }), ['Endodontics']);
});

test('inheritedTags: never from Prosthodontics or thin shows', () => {
  assert.deepEqual(inheritedTags({ labels: ['Prosthodontics'] }), []);
  assert.deepEqual(inheritedTags({ shares: [{ tag: 'Prosthodontics', tagged: 20, total: 22 }] }), []);
  assert.deepEqual(inheritedTags({ shares: [{ tag: 'Endodontics', tagged: 5, total: 6 }] }), []);
  assert.deepEqual(inheritedTags({ shares: [{ tag: 'Orthodontics', tagged: 5, total: 20 }] }), []);
});

test('isOffSpecialtyShow: OrthoPreneurs is off for an endodontist, on for an orthodontist', () => {
  const orthopreneurs = [{ tag: 'Orthodontics', tagged: 360, total: 637 }, { tag: 'General practice', tagged: 30, total: 637 }];
  assert.equal(isOffSpecialtyShow(orthopreneurs, 'Endodontics'), true);
  assert.equal(isOffSpecialtyShow(orthopreneurs, 'Orthodontics'), false);
});

test('isOffSpecialtyShow: general shows and prostho-heavy shows are never off', () => {
  const dentalDigest = [{ tag: 'Prosthodontics', tagged: 171, total: 326 }, { tag: 'Endodontics', tagged: 12, total: 326 }];
  assert.equal(isOffSpecialtyShow(dentalDigest, 'Endodontics'), false);
  assert.equal(isOffSpecialtyShow([{ tag: 'General practice', tagged: 80, total: 100 }], 'Periodontics'), false);
  assert.equal(isOffSpecialtyShow(undefined, 'Endodontics'), false);
  assert.equal(isOffSpecialtyShow([{ tag: 'Orthodontics', tagged: 8, total: 8 }], 'Endodontics'), false); // too few episodes to judge
});

test('isOffSpecialtyShow: a show with a real share of your specialty stays', () => {
  const mixed = [{ tag: 'Oral surgery', tagged: 60, total: 100 }, { tag: 'Periodontics', tagged: 20, total: 100 }];
  assert.equal(isOffSpecialtyShow(mixed, 'Periodontics'), false);
  assert.equal(isOffSpecialtyShow(mixed, 'Endodontics'), true);
});

test('groupShares groups rows by show', () => {
  const by = groupShares([
    { show_resource_id: 'a', tag: 'Endodontics', tagged: 1, total: 2 },
    { show_resource_id: 'a', tag: 'Pediatric', tagged: 1, total: 2 },
    { show_resource_id: 'b', tag: 'Orthodontics', tagged: 3, total: 3 },
  ]);
  assert.equal(by.get('a').length, 2);
  assert.deepEqual(by.get('b'), [{ tag: 'Orthodontics', tagged: 3, total: 3 }]);
});

test('expandQuery: dental synonyms, whole phrases only', () => {
  assert.deepEqual(expandQuery('rct failure'), ['root canal failure', 'endodontic treatment failure']);
  assert.ok(expandQuery('CBCT in endo').includes('cone beam in endo'));
  assert.ok(expandQuery('CBCT in endo').includes('CBCT in endodontics'));
  assert.deepEqual(expandQuery('practice growth'), []); // "ce" must not match inside "practice"
  assert.deepEqual(expandQuery('implant'), []);
  assert.deepEqual(expandQuery(''), []);
  assert.ok(expandQuery('a b c d e f g ai cbct tmj sdf ortho perio').length <= 6);
});
