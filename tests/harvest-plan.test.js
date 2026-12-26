import test from 'node:test';
import assert from 'node:assert/strict';
import { selectEpisodesToWrite, chunk, runPool } from '../lib/harvest-plan.js';

const ep = (guid, published_at) => ({ guid, published_at, title: guid });
const day = n => new Date(Date.UTC(2026, 0, n)).toISOString();

test('a never-seeded show writes the whole feed, in feed order', () => {
  const feed = [ep('c', day(3)), ep('a', day(1)), ep('b', day(2))];
  assert.deepEqual(selectEpisodesToWrite(feed, null).map(e => e.guid), ['c', 'a', 'b']);
  assert.deepEqual(selectEpisodesToWrite(feed, new Set()).map(e => e.guid), ['c', 'a', 'b']);
});

test('a seeded show writes only new guids plus the newest N', () => {
  // 10 episodes, newest first as feeds are; we already hold all but "new".
  const feed = [];
  for (let i = 10; i >= 1; i--) feed.push(ep(`e${i}`, day(i)));
  feed.splice(4, 0, ep('new', day(5))); // a re-issued/late item mid-feed
  const existing = new Set(feed.filter(e => e.guid !== 'new').map(e => e.guid));

  const out = selectEpisodesToWrite(feed, existing, 3).map(e => e.guid);
  // newest three by date: e10, e9, e8 — plus the unknown guid, feed order kept
  assert.deepEqual(out, ['e10', 'e9', 'e8', 'new']);
});

test('undated episodes count as oldest and are not in the recent window', () => {
  const feed = [ep('undated', null), ep('x', day(2)), ep('y', day(1))];
  const existing = new Set(['undated', 'x', 'y']);
  assert.deepEqual(selectEpisodesToWrite(feed, existing, 1).map(e => e.guid), ['x']);
  // ...but an undated episode we have never seen is still written
  assert.deepEqual(selectEpisodesToWrite(feed, new Set(['x', 'y']), 1).map(e => e.guid), ['undated', 'x']);
});

test('recent window of 0 writes only unknown guids', () => {
  const feed = [ep('a', day(2)), ep('b', day(1))];
  assert.deepEqual(selectEpisodesToWrite(feed, new Set(['a']), 0).map(e => e.guid), ['b']);
});

test('chunk splits into slices of at most size', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 100), []);
  assert.deepEqual(chunk([1, 2], 0), [[1], [2]]); // size floors at 1
});

test('runPool caps concurrency and finishes every item', async () => {
  let inFlight = 0, peak = 0;
  const done = [];
  const { started, errors } = await runPool([1, 2, 3, 4, 5, 6, 7], 3, async n => {
    inFlight++; peak = Math.max(peak, inFlight);
    await new Promise(r => setTimeout(r, 5));
    done.push(n); inFlight--;
  });
  assert.equal(started, 7);
  assert.equal(errors.length, 0);
  assert.equal(peak, 3);
  assert.deepEqual(done.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7]);
});

test('runPool stops taking new items once shouldStop says so', async () => {
  let taken = 0;
  const { started } = await runPool([1, 2, 3, 4, 5, 6], 2, async () => {
    taken++;
    await new Promise(r => setTimeout(r, 2));
  }, () => taken >= 3);
  assert.equal(started, 3);
});

test('a throwing worker does not kill its lane', async () => {
  const seen = [];
  const { started, errors } = await runPool([1, 2, 3, 4], 1, async n => {
    seen.push(n);
    if (n === 2) throw new Error('boom');
  });
  assert.equal(started, 4);
  assert.deepEqual(seen, [1, 2, 3, 4]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message, 'boom');
});
