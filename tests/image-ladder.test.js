// Run: npm test   (node --test tests)
import test from 'node:test';
import assert from 'node:assert/strict';
import { bookCoverImages, faviconSrc, isFaviconSrc, openLibraryCoverSrc, resourceImages, thumb, thumbAll } from '../lib/image-ladder.js';

const base = { URL: 'https://www.example.com/show', Name: 'A Show' };

test('walks human image, auto image, favicon in that order', () => {
  assert.deepEqual(
    resourceImages({ ...base, Type: 'Podcast', 'Image URL': 'https://x/h.jpg', 'Auto Image URL': 'https://x/a.jpg' }),
    ['https://x/h.jpg', 'https://x/a.jpg', '/api/airtable?logo=example.com'],
  );
});

test('owner or live images go first and duplicates collapse', () => {
  assert.deepEqual(
    resourceImages({ ...base, 'Image URL': 'https://x/h.jpg' }, { before: ['https://x/o.jpg', 'https://x/h.jpg', null] }),
    ['https://x/o.jpg', 'https://x/h.jpg', '/api/airtable?logo=example.com'],
  );
});

test('books try Open Library before the favicon; book cards skip the favicon', () => {
  const book = { ...base, Type: 'Book', Name: 'Pathways of the Pulp', 'Image URL': 'https://x/h.jpg' };
  const cover = openLibraryCoverSrc(book.Name);
  assert.ok(cover.endsWith('Pathways%20of%20the%20Pulp-M.jpg?default=false'));
  assert.deepEqual(resourceImages(book), ['https://x/h.jpg', cover, '/api/airtable?logo=example.com']);
  assert.deepEqual(bookCoverImages(book), ['https://x/h.jpg', cover]);
});

test('YouTube channels try the channel avatar before the YouTube favicon', () => {
  const list = resourceImages({ Type: 'YouTube', URL: 'https://www.youtube.com/@endo' });
  assert.equal(list[0], '/api/youtube-thumb?url=https%3A%2F%2Fwww.youtube.com%2F%40endo');
  assert.ok(isFaviconSrc(list[1]));
});

test('no images and no usable URL leaves nothing to try', () => {
  assert.deepEqual(resourceImages({ URL: 'not a url' }), []);
  assert.deepEqual(resourceImages(null), []);
});

test('thumb routes remote images through the optimizer at the requested width', () => {
  const t = thumb('https://cdn.example.com/art/3000.jpg', 384);
  assert.equal(t, '/_next/image?url=https%3A%2F%2Fcdn.example.com%2Fart%2F3000.jpg&w=384&q=75');
  assert.equal(thumb('http://old.example.com/a.png', 128).startsWith('/_next/image?url=http%3A'), true);
});

test('thumb leaves relative, data and already-optimized sources alone', () => {
  assert.equal(thumb('/api/airtable?logo=example.com'), '/api/airtable?logo=example.com');
  assert.equal(thumb('/api/youtube-thumb?url=x'), '/api/youtube-thumb?url=x');
  assert.equal(thumb('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  const once = thumb('https://a.b/c.jpg');
  assert.equal(thumb(once), once);
  assert.equal(thumb(null), null);
  assert.equal(thumb(undefined), undefined);
});

test('favicon detection survives thumbAll', () => {
  const fav = faviconSrc('https://www.example.com/page');
  const list = thumbAll(['https://host/art.jpg', fav], 128);
  assert.equal(isFaviconSrc(list[1]), true);
  assert.equal(list[0].startsWith('/_next/image'), true);
});
