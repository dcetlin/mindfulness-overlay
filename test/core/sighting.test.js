import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteOf, kindOf, toSighting, pageKey } from '../../src/core/sighting.js';
import { normalizeSettings, normalizeSites, DEFAULT_SETTINGS } from '../../src/core/vocabulary.js';

const SITES = DEFAULT_SETTINGS.sites;

test('siteOf matches the site and its subdomains, nothing else', () => {
  assert.equal(siteOf('www.youtube.com', SITES), 'youtube.com');
  assert.equal(siteOf('m.youtube.com', SITES), 'youtube.com');
  assert.equal(siteOf('x.com', SITES), 'x.com');
  assert.equal(siteOf('notyoutube.com', SITES), null);
  assert.equal(siteOf('example.com', SITES), null);
});

test('kindOf reads YouTube and X shapes', () => {
  assert.equal(kindOf('/watch'), 'watch');
  assert.equal(kindOf('/shorts/abc123'), 'watch');
  assert.equal(kindOf('/someone/status/1234567890'), 'watch');
  assert.equal(kindOf('/results'), 'search');
  assert.equal(kindOf('/search'), 'search');
  assert.equal(kindOf('/'), 'feed');
  assert.equal(kindOf('/home'), 'feed');
  assert.equal(kindOf('/@channel/videos'), 'feed');
});

test('a sighting keeps the site and kind and nothing of the URL', () => {
  const s = toSighting('https://www.youtube.com/watch?v=SECRET&t=42', SITES);
  assert.deepEqual(s, { site: 'youtube.com', kind: 'watch' });
  assert.ok(!JSON.stringify(s).includes('SECRET'));
  assert.equal(toSighting('https://example.com/watch?v=1', SITES), null);
  assert.equal(toSighting('chrome://extensions', SITES), null);
  assert.equal(toSighting('not a url', SITES), null);
});

test('pageKey tells videos apart, ignores noise params, and hides the id behind a salt', () => {
  const a = pageKey('https://www.youtube.com/watch?v=AAA', 's1');
  assert.equal(a, pageKey('https://www.youtube.com/watch?v=AAA&pp=xyz&t=10', 's1'));
  assert.notEqual(a, pageKey('https://www.youtube.com/watch?v=BBB', 's1'));
  assert.notEqual(pageKey('https://x.com/search?q=one', 's1'), pageKey('https://x.com/search?q=two', 's1'));
  assert.match(a, /^[0-9a-f]{8}$/);
  assert.ok(!a.includes('AAA'));
  assert.notEqual(a, pageKey('https://www.youtube.com/watch?v=AAA', 's2'), 'another session, another key');
});

test('settings normalize: defaults fill gaps, numbers clamp, junk falls back', () => {
  assert.deepEqual(normalizeSettings(undefined), { ...DEFAULT_SETTINGS, limits: { ...DEFAULT_SETTINGS.limits }, sites: [...SITES] });
  const s = normalizeSettings({ limits: { chain: '7', dwell: 0, hops: 'x' }, holdSeconds: 9999, topRung: 'invite', walkTab: 'closed' });
  assert.deepEqual(s.limits, { chain: 7, dwell: 1, returns: 5, hops: 4 });
  assert.equal(s.holdSeconds, 120);
  assert.equal(s.topRung, 'invite');
  assert.equal(s.walkTab, 'closed');
  assert.equal(normalizeSettings({ topRung: 'wall' }).topRung, 'hold');
});

test('sites normalize from whatever was typed', () => {
  assert.deepEqual(
    normalizeSites(['https://www.YouTube.com/feed', 'x.com', 'x.com', 'reddit.com:443', 'nonsense', '', 42]),
    ['youtube.com', 'x.com', 'reddit.com'],
  );
});

test('one https origin pattern per site', async () => {
  const { originFor } = await import('../../src/core/sighting.js');
  assert.equal(originFor('youtube.com'), 'https://*.youtube.com/*');
});
