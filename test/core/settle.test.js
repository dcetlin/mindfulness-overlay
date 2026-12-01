// The overlay's gate (#12): every cue is settled against what ships, so a
// cue from an older service worker never breaks a button. The overlay is a
// classic script that can't import the core, so this holds its SHIPPED cue
// to what cue.js builds and settings.js ships.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { cueFor } from '../../src/core/cue.js';
import { DEFAULT_SETTINGS } from '../../src/core/settings.js';
import { keepWaitSeconds } from '../../src/core/signals.js';
import { PRACTICES, MOMENTS, RUNGS } from '../../src/core/vocabulary.js';

const sandbox = vm.createContext({});
vm.runInContext(readFileSync(new URL('../../src/overlay/overlay.js', import.meta.url), 'utf8'), sandbox);
/** @type {(cue: unknown) => any} */
const settleCue = (cue) => JSON.parse(JSON.stringify(sandbox.mindfulnessOverlay.settleCue(cue)));

const words = {
  whisper: ['w'], veil: ['v'], pause: ['p'], breath: ['b'], posture: ['p1', 'p2'], walk: ['k'], journal: ['j'],
  choose: ['c'], thanks: ['t'], leave: ['l'],
};
const cue = (rung, settings = DEFAULT_SETTINGS) => cueFor({ rung, signal: 'chain', value: 5, words, rotation: {}, settings, random: () => 0 }).cue;

/** Every key path in a value, arrays read through their first item. */
function shapeOf(value, at = '') {
  if (Array.isArray(value)) return value.length ? shapeOf(value[0], `${at}[]`) : [`${at}[]`];
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => shapeOf(v, at ? `${at}.${k}` : k));
  return [`${at}:${typeof value}`];
}

test('a whole cue passes the gate as it came', () => {
  for (const rung of ['whisper', 'veil', 'pause']) assert.deepEqual(settleCue(cue(rung)), JSON.parse(JSON.stringify(cue(rung))), rung);
  const own = { ...DEFAULT_SETTINGS, holdSeconds: 40, topRung: 'invite', afterwards: { breath: 'back', posture: 'close', walk: 'close', journal: 'choose' } };
  assert.deepEqual(settleCue(cue('pause', own)), JSON.parse(JSON.stringify(cue('pause', own))));
});

test('every field a cue carries has what ships behind it, of the same kind', () => {
  // A new cue field without a default here fails this test, not a button.
  // Lists of one item each, so what ships for their items shows.
  assert.deepEqual(shapeOf(settleCue({ offers: [{ lines: [''] }] })).sort(), shapeOf(cue('veil')).sort());
});

test('what ships at the gate is what cue.js and settings.js ship', () => {
  const shipped = settleCue({});
  assert.deepEqual(shipped.afterwards, { ...DEFAULT_SETTINGS.afterwards });
  assert.equal(shipped.holdSeconds, DEFAULT_SETTINGS.holdSeconds);
  assert.equal(shipped.windowMinutes, DEFAULT_SETTINGS.windowMinutes);
  assert.equal(shipped.topRung, DEFAULT_SETTINGS.topRung);
  assert.equal(shipped.featured, PRACTICES[0]);
  assert.equal(shipped.kept, 0);
  assert.equal(shipped.keepWaitSeconds, keepWaitSeconds(0));
  assert.deepEqual(Object.keys(shipped.moments), [...MOMENTS]);
  assert.ok(RUNGS.includes(shipped.rung));
  assert.deepEqual(shipped.offers, [], 'a cue with no offers offers none');
});

test('an older cue (no afterwards, featured, kept or card hints) takes what ships', () => {
  const { afterwards, featured, kept, keepWaitSeconds: wait, ...rest } = cue('veil');
  const old = { ...rest, offers: rest.offers.map(({ cardHint, ...o }) => o) };
  const settled = settleCue(old);
  assert.deepEqual(settled.afterwards, { ...DEFAULT_SETTINGS.afterwards });
  assert.equal(settled.afterwards.posture, 'back', 'Done on posture has somewhere to go');
  assert.equal(settled.featured, 'breath');
  assert.equal(settled.keepWaitSeconds, keepWaitSeconds(0));
  assert.ok(settled.offers.every((o) => o.cardHint === ''));
  assert.deepEqual(settled.offers.map((o) => o.lines), old.offers.map((o) => o.lines), 'the words it did carry stay');
});

test('a field of the wrong kind takes what ships; a part only partly there is filled', () => {
  const settled = settleCue({ ...cue('veil'), holdSeconds: '15', afterwards: { walk: 'close' }, moments: null });
  assert.equal(settled.holdSeconds, DEFAULT_SETTINGS.holdSeconds);
  assert.deepEqual(settled.afterwards, { ...DEFAULT_SETTINGS.afterwards, walk: 'close' });
  assert.deepEqual(settled.moments, { choose: '', thanks: '', leave: '' });
});
