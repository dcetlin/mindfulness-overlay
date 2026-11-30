import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driftOf, rungFor, nextRung, inChosenWindow, signalLine } from '../../src/core/drift.js';
import { RECUR_MINUTES } from '../../src/core/vocabulary.js';

const LIMITS = { chain: 4, dwell: 20, returns: 5, hops: 4 };
const ZERO = { chain: 0, dwell: 0, returns: 0, hops: 0 };
const MIN = 60_000;
const T0 = 1_700_000_000_000;
const none = { rung: null, at: 0 };

test('drift is the strongest signal over its limit', () => {
  assert.deepEqual(driftOf(ZERO, LIMITS), { drift: 0, signal: 'chain' });
  assert.deepEqual(driftOf({ ...ZERO, chain: 2, dwell: 15 }, LIMITS), { drift: 0.75, signal: 'dwell' });
  assert.deepEqual(driftOf({ ...ZERO, hops: 6, returns: 5 }, LIMITS), { drift: 1.5, signal: 'hops' });
});

test('rungs arrive at 1×, 1.5× and 2×', () => {
  assert.equal(rungFor(0.99), null);
  assert.equal(rungFor(1), 'whisper');
  assert.equal(rungFor(1.49), 'whisper');
  assert.equal(rungFor(1.5), 'veil');
  assert.equal(rungFor(1.99), 'veil');
  assert.equal(rungFor(2), 'pause');
  assert.equal(rungFor(7), 'pause');
});

test('a rung shows when drift climbs to it, once', () => {
  let r = nextRung({ drift: 1, memory: none, now: T0, chosenUntil: 0 });
  assert.equal(r.show, 'whisper');
  r = nextRung({ drift: 1.25, memory: r.memory, now: T0 + MIN, chosenUntil: 0 });
  assert.equal(r.show, null, 'no second whisper a minute later');
  r = nextRung({ drift: 1.5, memory: r.memory, now: T0 + 2 * MIN, chosenUntil: 0 });
  assert.equal(r.show, 'veil');
  r = nextRung({ drift: 2, memory: r.memory, now: T0 + 2 * MIN + 1, chosenUntil: 0 });
  assert.equal(r.show, 'pause', 'climbing shows at once, no recur wait');
});

test('a rung recurs while drift holds there', () => {
  const memory = { rung: 'veil', at: T0 };
  assert.equal(nextRung({ drift: 1.6, memory, now: T0 + RECUR_MINUTES * MIN - 1, chosenUntil: 0 }).show, null);
  assert.equal(nextRung({ drift: 1.6, memory, now: T0 + RECUR_MINUTES * MIN, chosenUntil: 0 }).show, 'veil');
});

test('falling below the limit forgets the rung; falling one rung keeps the lower', () => {
  const memory = { rung: 'veil', at: T0 };
  assert.deepEqual(nextRung({ drift: 0.5, memory, now: T0 + 1, chosenUntil: 0 }), { show: null, memory: none });
  const fell = nextRung({ drift: 1.2, memory, now: T0 + 1, chosenUntil: 0 });
  assert.deepEqual(fell, { show: null, memory: { rung: 'whisper', at: T0 } });
});

test('a chosen window silences every rung until it ends', () => {
  const until = T0 + 15 * MIN;
  assert.equal(inChosenWindow(until, T0), true);
  assert.equal(inChosenWindow(until, until), false);
  assert.equal(nextRung({ drift: 3, memory: none, now: T0, chosenUntil: until }).show, null);
  assert.equal(nextRung({ drift: 3, memory: none, now: until, chosenUntil: until }).show, 'pause');
});

test('signal lines read as plain speech', () => {
  assert.equal(signalLine('chain', 6), '6 videos or posts in a row');
  assert.equal(signalLine('dwell', 1), '1 minute in the feed');
  assert.equal(signalLine('returns', 5), 'back 5 times this hour');
  assert.equal(signalLine('hops', 4), '4 searches, nothing settled');
});
