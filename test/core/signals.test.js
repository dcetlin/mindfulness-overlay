import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptySignals, readSignals, onPage, onArrive, onStay, afterRest, afterPractice, onSeen, signalValues, onKeepWatching, keptOf, keepWaitSeconds } from '../../src/core/signals.js';
import { REST_MINUTES, RETURN_GAP_MINUTES } from '../../src/core/vocabulary.js';

const MIN = 60_000;
const T0 = 1_700_000_000_000;

test('chain counts items in a row; feed pages do not break it', () => {
  let s = emptySignals();
  s = onPage(s, 'item', T0);
  s = onPage(s, 'feed', T0 + MIN);
  s = onPage(s, 'item', T0 + 2 * MIN);
  s = onPage(s, 'item', T0 + 3 * MIN);
  assert.equal(signalValues(s, T0 + 3 * MIN).chain, 3);
});

test('hops count searches until an item settles them', () => {
  let s = emptySignals();
  s = onPage(s, 'search', T0);
  s = onPage(s, 'search', T0 + 1000);
  s = onPage(s, 'search', T0 + 2000);
  assert.equal(signalValues(s, T0 + 2000).hops, 3);
  s = onPage(s, 'item', T0 + 3000);
  assert.equal(signalValues(s, T0 + 3000).hops, 0);
});

test('dwell counts feed minutes only', () => {
  let s = emptySignals();
  s = onStay(s, 7 * MIN, 'feed', T0);
  s = onStay(s, 30 * MIN, 'item', T0);
  s = onStay(s, 5.5 * MIN, 'feed', T0);
  assert.equal(signalValues(s, T0).dwell, 12);
});

test('returns count arrivals after a gap, over a rolling hour', () => {
  let s = emptySignals();
  s = onArrive(s, T0); // first arrival counts
  s = onArrive(s, T0 + 30_000); // a quick tab flick does not
  s = onArrive(s, T0 + 30_000 + RETURN_GAP_MINUTES * MIN); // a real return does
  assert.equal(signalValues(s, T0 + 5 * MIN).returns, 2);
  // An hour after the first arrival it has rolled off.
  assert.equal(signalValues(s, T0 + 60 * MIN).returns, 1);
});

test('a rest away starts chain, dwell and hops over, but not returns', () => {
  let s = emptySignals();
  s = onArrive(s, T0);
  s = onPage(s, 'item', T0);
  s = onPage(s, 'search', T0);
  s = onStay(s, 9 * MIN, 'feed', T0 + 9 * MIN);
  const later = T0 + 9 * MIN + REST_MINUTES * MIN;
  assert.deepEqual(signalValues(s, later), { chain: 0, dwell: 0, hops: 0, returns: 1 });
  // Just short of a rest, nothing resets.
  assert.equal(signalValues(s, later - 1).chain, 1);
  // The next page after a rest starts a fresh chain at 1.
  assert.equal(onPage(s, 'item', later).chain, 1);
  assert.equal(afterRest(s, later).returns.length, 1);
});

test('readSignals repairs partial or corrupt records', () => {
  assert.deepEqual(readSignals(undefined), emptySignals());
  assert.deepEqual(readSignals({ chain: 3, dwellMs: -5, returns: 'x', hops: NaN }), { ...emptySignals(), chain: 3 });
});

test('Keep watching counts in the run, never resets a signal; a rest or a practice resets it', () => {
  let s = onArrive(emptySignals(), T0);
  s = onPage(s, 'item', T0);
  s = onKeepWatching(s, T0 + MIN);
  s = onKeepWatching(s, T0 + 2 * MIN);
  assert.equal(keptOf(s, T0 + 2 * MIN), 2);
  assert.equal(s.chain, 1, 'the chain goes on climbing');
  assert.equal(keepWaitSeconds(keptOf(s, T0 + 2 * MIN)), 12);
  assert.equal(keptOf(afterPractice(s), T0 + 2 * MIN), 0, 'a practice resets it');
  s = onStay(s, 0, 'item', T0 + 2 * MIN);
  assert.equal(keptOf(s, T0 + 2 * MIN + REST_MINUTES * MIN), 0, 'a rest resets it');
  assert.equal(onSeen(s, T0 + 2 * MIN + REST_MINUTES * MIN).kept, 0, 'so does a rest seen inside a chosen window');
  assert.equal(readSignals({ kept: 3 }).kept, 3);
  assert.equal(readSignals({}).kept, 0);
});
