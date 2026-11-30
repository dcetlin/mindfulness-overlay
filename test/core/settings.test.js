import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSettings, DEFAULT_SETTINGS } from '../../src/core/settings.js';

const SITES = DEFAULT_SETTINGS.sites;

test('settings normalize: defaults fill gaps, numbers clamp, junk falls back', () => {
  assert.deepEqual(normalizeSettings(undefined), { ...DEFAULT_SETTINGS, limits: { ...DEFAULT_SETTINGS.limits }, sites: [...SITES] });
  const s = normalizeSettings({ limits: { chain: '7', dwell: 0, hops: 'x' }, holdSeconds: 9999, topRung: 'invite', walkTab: 'closed' });
  assert.deepEqual(s.limits, { chain: 7, dwell: 1, returns: 5, hops: 4 });
  assert.equal(s.holdSeconds, 120);
  assert.equal(s.topRung, 'invite');
  assert.equal(s.walkTab, 'closed');
  assert.equal(normalizeSettings({ topRung: 'wall' }).topRung, 'hold');
});

test('watched sites in settings are normalized by the inbound gate', () => {
  assert.deepEqual(normalizeSettings({ sites: ['https://www.Reddit.com/r/x', 'reddit.com'] }).sites, ['reddit.com']);
  assert.deepEqual(normalizeSettings({ sites: 'youtube.com' }).sites, [...SITES], 'not a list: the defaults');
});
