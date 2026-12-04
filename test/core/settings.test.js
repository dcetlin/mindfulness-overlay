import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings, DEFAULT_SETTINGS, DEFAULT_LIMITS, SITE_LIMITS, BOUNDS, limitsFor, defaultLimitsFor } from '../../src/core/settings.js';

const SITES = DEFAULT_SETTINGS.sites;

test('settings normalize: defaults fill gaps, numbers clamp, junk falls back', () => {
  assert.deepEqual(normalizeSettings(undefined), { ...DEFAULT_SETTINGS, siteLimits: {}, sites: [...SITES] });
  const s = normalizeSettings({ holdSeconds: 9999, topRung: 'invite' });
  assert.equal(s.holdSeconds, 120);
  assert.equal(s.topRung, 'invite');
  assert.equal(normalizeSettings({ topRung: 'wall' }).topRung, 'hold');
  assert.equal('limits' in normalizeSettings({ limits: { chain: 2 } }), false, 'no stored limits for every site any more');
});

test('watched sites in settings are normalized by the inbound gate', () => {
  assert.deepEqual(normalizeSettings({ sites: ['https://www.Reddit.com/r/x', 'reddit.com'] }).sites, ['reddit.com']);
  assert.deepEqual(normalizeSettings({ sites: 'youtube.com' }).sites, [...SITES], 'not a list: the defaults');
});

test("a site's limits: its defaults (what ships), then your own", () => {
  const s = normalizeSettings({});
  assert.deepEqual(limitsFor(s, 'youtube.com'), { chain: 4, dwell: 20, returns: 5, hops: 4 });
  assert.deepEqual(limitsFor(s, 'x.com'), { chain: 15, dwell: 15, returns: 6, hops: 4 });
  assert.deepEqual(limitsFor(s, 'reddit.com'), DEFAULT_LIMITS, 'any other site: what ships for any site');

  const tuned = normalizeSettings({ siteLimits: { 'x.com': { dwell: 30 }, 'youtube.com': { chain: 2 } } });
  assert.deepEqual(limitsFor(tuned, 'x.com'), { chain: 15, dwell: 30, returns: 6, hops: 4 }, 'your own over what ships');
  assert.deepEqual(limitsFor(tuned, 'youtube.com'), { chain: 2, dwell: 20, returns: 5, hops: 4 });
  assert.deepEqual(defaultLimitsFor('x.com'), { chain: 15, dwell: 15, returns: 6, hops: 4 }, 'what "Use defaults" restores on x.com');
  assert.deepEqual(defaultLimitsFor('youtube.com'), DEFAULT_LIMITS);
  for (const own of [DEFAULT_LIMITS, ...Object.values(SITE_LIMITS)]) {
    for (const [signal, n] of Object.entries(own)) assert.ok(n >= BOUNDS[signal][0] && n <= BOUNDS[signal][1], `${signal} ships in bounds`);
  }
});

test('site limits normalize: clamped, junk dropped, aliases folded', () => {
  const s = normalizeSettings({
    siteLimits: { 'https://www.YouTube.com/': { chain: '99', dwell: 'x', returns: null }, 'twitter.com': { hops: 3 }, nonsense: { chain: 2 }, 'x.com': 'no' },
  });
  assert.deepEqual(s.siteLimits, { 'youtube.com': { chain: 20 }, 'x.com': { hops: 3 } });
  assert.deepEqual(normalizeSettings({ siteLimits: { 'youtube.com': { dwell: 'x' } } }).siteLimits, {}, 'nothing of your own left: no entry');
});

test("v1 limits become each site's own, except where a site ships its own; Use defaults restores what ships", () => {
  const v1 = { limits: { chain: 2, dwell: 20, returns: 5, hops: 4 }, holdSeconds: 5, sites: ['youtube.com', 'x.com', 'twitter.com'] };
  const s = normalizeSettings(v1);
  assert.deepEqual(s.siteLimits, { 'youtube.com': { chain: 2 } }, 'only what differs from what ships, and not on x.com');
  assert.deepEqual(s.sites, ['youtube.com', 'x.com']);
  assert.deepEqual(limitsFor(s, 'youtube.com'), { chain: 2, dwell: 20, returns: 5, hops: 4 }, 'nothing lost');
  assert.deepEqual(limitsFor(s, 'x.com'), defaultLimitsFor('x.com'), 'x.com keeps what ships for it');

  // Use defaults on youtube.com clears its own: back to what ships. (That it sticks once saved is store.test.js's.)
  const { 'youtube.com': _, ...rest } = s.siteLimits;
  assert.equal(limitsFor({ ...s, siteLimits: rest }, 'youtube.com').chain, 4);

  const wide = normalizeSettings({ limits: { chain: 6, dwell: 25, hops: 'x' }, siteLimits: { 'youtube.com': { chain: 9 } }, sites: ['youtube.com', 'reddit.com', 'x.com'] });
  assert.deepEqual(wide.siteLimits, { 'youtube.com': { dwell: 25, chain: 9 }, 'reddit.com': { chain: 6, dwell: 25 } }, 'a limit set since wins; junk is ignored');
  assert.deepEqual(normalizeSettings({ limits: DEFAULT_LIMITS }).siteLimits, {}, 'v1 limits as shipped: nothing of your own');
  assert.deepEqual(normalizeSettings({ sites: ['twitter.com'] }).sites, ['x.com'], 'twitter.com alone is x.com');
});

test('afterwards: one per practice, with defaults; v1.2\'s walkTab closed becomes walk → close', () => {
  assert.deepEqual(normalizeSettings({}).afterwards, { breath: 'choose', posture: 'back', walk: 'veiled', journal: 'back' });
  assert.deepEqual(normalizeSettings({ afterwards: { journal: 'close', posture: 'nonsense' } }).afterwards, { breath: 'choose', posture: 'back', walk: 'veiled', journal: 'close' });
  assert.equal(normalizeSettings({ walkTab: 'closed' }).afterwards.walk, 'close');
  assert.equal(normalizeSettings({ walkTab: 'veiled' }).afterwards.walk, 'veiled');
  assert.equal(normalizeSettings({ walkTab: 'closed', afterwards: { walk: 'back' } }).afterwards.walk, 'back', 'a walk afterwards set since wins');
  assert.equal('walkTab' in normalizeSettings({ walkTab: 'closed' }), false, 'the old key goes with the next save');
});

test('Obsidian vault: empty by default, trimmed, capped, and junk is none', () => {
  assert.equal(normalizeSettings({}).obsidianVault, '');
  assert.equal(normalizeSettings({ obsidianVault: '  Sample Vault  ' }).obsidianVault, 'Sample Vault');
  assert.equal(normalizeSettings({ obsidianVault: 42 }).obsidianVault, '');
  assert.equal(normalizeSettings({ obsidianVault: 'v'.repeat(500) }).obsidianVault.length, 200);
});
