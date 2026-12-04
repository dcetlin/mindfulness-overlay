import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, readState, onTabPage, onTabAttention, onTick, onTabClosed, onPractice, onChosenWindow, rungDue, onRungMissed, anyAttending, inChosenWindow,
} from '../../src/core/state.js';
import { signalValues } from '../../src/core/signals.js';
import { DEFAULT_LIMITS } from '../../src/core/settings.js';
import { MAX_SPAN_MINUTES } from '../../src/core/vocabulary.js';

const MIN = 60_000;
const T0 = 1_700_000_000_000;
const LIMITS = DEFAULT_LIMITS;
const yt = (kind) => ({ site: 'youtube.com', kind });
const values = (state, now) => signalValues(state.signals['youtube.com'], now);

/** Tick every minute after `from`, up to and including `to`, as the shell's dwell alarm does. */
function tickEach(state, from, to) {
  for (let t = from + MIN; t <= to; t += MIN) state = onTick(state, t).state;
  return state;
}

/** Watch n videos in tab 1, one a minute. */
function watch(state, n, start = T0) {
  for (let i = 0; i < n; i++) state = onTabPage(state, 1, yt('item'), 'v' + i, start + i * MIN).state;
  return state;
}

test('a repeat report of the same page is ignored', () => {
  let { state, site } = onTabPage(emptyState(), 1, yt('item'), 'a', T0);
  assert.equal(site, 'youtube.com');
  const again = onTabPage(state, 1, yt('item'), 'a', T0 + 1000);
  assert.equal(again.site, null);
  assert.equal(again.state, state);
  assert.equal(values(again.state, T0).chain, 1);
});

test('the chain climbs the rungs: whisper at 4, veil at 6, pause at 8', () => {
  const shown = [];
  let state = emptyState();
  for (let i = 0; i < 8; i++) {
    const now = T0 + i * MIN;
    state = onTabPage(state, 1, yt('item'), 'v' + i, now).state;
    const d = rungDue(state, 'youtube.com', LIMITS, now);
    state = d.state;
    if (d.show) shown.push([i + 1, d.show, d.signal, d.value]);
  }
  assert.deepEqual(shown, [
    [4, 'whisper', 'chain', 4],
    [6, 'veil', 'chain', 6],
    [8, 'pause', 'chain', 8],
  ]);
});

test('dwell accrues only while a feed tab has attention, on each tick', () => {
  let { state } = onTabPage(emptyState(), 1, yt('feed'), 'home', T0);
  assert.equal(anyAttending(state), false);
  state = onTabAttention(state, 1, true, T0).state;
  assert.equal(anyAttending(state), true);
  state = tickEach(state, T0, T0 + 14 * MIN);
  state = onTabAttention(state, 1, false, T0 + 15 * MIN).state;
  state = onTick(state, T0 + 20 * MIN).state; // no attention: nothing accrues
  assert.equal(values(state, T0 + 20 * MIN).dwell, 15);
  // Ten minutes away is a rest: dwell starts over.
  assert.equal(values(state, T0 + 25 * MIN).dwell, 0);
  assert.equal(anyAttending(state), false);
});

test('switching to an item stops dwell; the feed time before it counts', () => {
  let { state } = onTabPage(emptyState(), 1, yt('feed'), 'home', T0);
  state = onTabAttention(state, 1, true, T0).state;
  state = onTabPage(state, 1, yt('item'), 'v', T0 + 3 * MIN).state;
  state = tickEach(state, T0 + 3 * MIN, T0 + 30 * MIN);
  assert.equal(values(state, T0 + 30 * MIN).dwell, 3);
});

test('arriving with attention counts a return; a closed tab settles its time', () => {
  let { state } = onTabPage(emptyState(), 1, yt('feed'), 'home', T0);
  state = onTabAttention(state, 1, true, T0).state;
  state = onTabAttention(state, 1, false, T0 + MIN).state;
  state = onTabAttention(state, 1, true, T0 + 5 * MIN).state;
  assert.equal(values(state, T0 + 5 * MIN).returns, 2);
  state = tickEach(state, T0 + 5 * MIN, T0 + 8 * MIN);
  state = onTabClosed(state, 1, T0 + 9 * MIN);
  assert.equal(state.tabs[1], undefined);
  assert.equal(values(state, T0 + 9 * MIN).dwell, 5);
});

test('leaving the watched sites drops the tab', () => {
  let { state } = onTabPage(emptyState(), 1, yt('feed'), 'home', T0);
  state = onTabPage(state, 1, null, '', T0 + MIN).state;
  assert.deepEqual(state.tabs, {});
});

test('a practice clears every signal and rung memory', () => {
  let state = watch(emptyState(), 7);
  state = rungDue(state, 'youtube.com', LIMITS, T0 + 7 * MIN).state;
  assert.equal(state.rungs['youtube.com'].rung, 'veil');
  state = onPractice(state);
  assert.deepEqual(values(state, T0 + 7 * MIN), { chain: 0, dwell: 0, returns: 0, hops: 0 });
  assert.deepEqual(state.rungs, {});
});

test('a chosen window resets, then keeps signals and rungs quiet until it ends', () => {
  let state = watch(emptyState(), 7);
  state = onChosenWindow(state, T0 + 7 * MIN, 15);
  state = watch(state, 10, T0 + 8 * MIN); // ten more videos, inside the window
  assert.equal(values(state, T0 + 18 * MIN).chain, 0);
  assert.equal(rungDue(state, 'youtube.com', LIMITS, T0 + 18 * MIN).show, null);
  // After the window, counting resumes from zero.
  const after = T0 + 23 * MIN;
  state = onTabPage(state, 1, yt('item'), 'later', after).state;
  assert.equal(values(state, after).chain, 1);
  // A 0-minute window ends one early.
  assert.equal(onChosenWindow(state, after, 0).chosenUntil, 0);
});

test('inside a chosen window, attention and minutes count nothing but keep the site seen', () => {
  const until = T0 + 15 * MIN;
  assert.equal(inChosenWindow(until, T0), true);
  assert.equal(inChosenWindow(until, until), false);
  let state = onChosenWindow(emptyState(), T0, 15);
  state = onTabPage(state, 1, yt('feed'), 'f', T0).state;
  assert.equal(state.signals['youtube.com'].lastSeen, 0, 'a page alone does not mark the site seen');
  state = onTabAttention(state, 1, true, T0 + MIN).state;
  state = onTick(state, T0 + 10 * MIN).state;
  const s = state.signals['youtube.com'];
  assert.deepEqual([s.returns.length, s.dwellMs, s.lastSeen], [0, 0, T0 + 10 * MIN]);
  // Past the window, each minute counts again, including the one settled
  // at the window's end.
  state = tickEach(state, T0 + 10 * MIN, until + 5 * MIN);
  assert.equal(values(state, until + 5 * MIN).dwell, 6);
});

test('a span of attention adds at most MAX_SPAN_MINUTES of dwell: a computer asleep on the feed is not time in it', () => {
  let state = onTabPage(emptyState(), 1, yt('feed'), 'f', T0).state;
  state = onTabAttention(state, 1, true, T0).state;
  state = onTick(state, T0 + MIN).state;                    // one minute in the feed
  state = onTick(state, T0 + 7 * MIN).state;                // a six-minute nap: past the cap, short of a rest
  assert.equal(values(state, T0 + 7 * MIN).dwell, 1 + MAX_SPAN_MINUTES);
});

test('waking after a sleep as long as a rest is a rest: the run starts over, and nothing is due', () => {
  let state = onTabPage(emptyState(), 1, yt('feed'), 'f', T0).state;
  state = onTabAttention(state, 1, true, T0).state;
  state = tickEach(state, T0, T0 + 28 * MIN);                     // 28 minutes in the feed: near the veil
  const wake = T0 + 28 * MIN + 8 * 60 * MIN;
  state = onTick(state, wake).state;                               // the alarm fires on waking
  assert.deepEqual(values(state, wake), { chain: 0, dwell: 0, returns: 1, hops: 0 }, 'waking is an arrival after a rest');
  assert.equal(rungDue(state, 'youtube.com', LIMITS, wake).show, null);
  assert.equal(state.signals['youtube.com'].runStart, wake);
});

test('readState accepts empty or partial storage', () => {
  assert.deepEqual(readState({}), emptyState());
  const s = readState({ signals: { 'x.com': { chain: 2 } }, chosenUntil: 5 });
  assert.equal(s.signals['x.com'].chain, 2);
  assert.equal(s.chosenUntil, 5);
});

test('state kept under twitter.com, from before it counted as x.com, is dropped', () => {
  const s = readState({ signals: { 'twitter.com': { chain: 3 }, 'x.com': { chain: 1 } }, rungs: { 'twitter.com': { rung: 'veil', at: 1 } } });
  assert.deepEqual(Object.keys(s.signals), ['x.com']);
  assert.deepEqual(s.rungs, {});
});

test('each site climbs at its own limits', () => {
  const x = { chain: 15, dwell: 15, returns: 6, hops: 4 };
  let s = emptyState();
  for (let i = 0; i < 4; i++) s = onTabPage(s, 1, { site: 'x.com', kind: 'item' }, 'p' + i, T0 + i).state;
  assert.equal(rungDue(s, 'x.com', x, T0 + 10).show, null, 'four posts are not a chain on X');
  assert.equal(rungDue(s, 'x.com', LIMITS, T0 + 10).show, 'whisper', 'but would be at the default limits');
});

test('a rung no page drew is not remembered as shown: the next evaluation brings it again', () => {
  let state = watch(emptyState(), 6);
  const before = state.rungs['youtube.com'];
  const due = rungDue(state, 'youtube.com', LIMITS, T0 + 6 * MIN);
  assert.equal(due.show, 'veil');
  state = onRungMissed(due.state, 'youtube.com', before);
  assert.equal(rungDue(state, 'youtube.com', LIMITS, T0 + 6 * MIN + 1000).show, 'veil');
});
