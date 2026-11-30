import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dayOf, lastDays, emptyTally, readHistory, tallyUpdate, tallyPractice, tallyWindow, tallyKeepWatching, tallyOf, KEEP_DAYS,
} from '../../src/core/history.js';
import { MAX_SPAN_MINUTES } from '../../src/core/vocabulary.js';
import { emptyState, onTabPage, onTabAttention, onTick, onTabClosed, onChosenWindow, onKeepWatching } from '../../src/core/state.js';

const MIN = 60_000;
// Local times, so the day boundaries hold in any time zone.
const at = (d, h, m = 0) => new Date(2026, 10, d, h, m).getTime();
const yt = (kind) => ({ site: 'youtube.com', kind });

/** Apply a state change and tally it, as the shell's update() does. */
function step(history, before, after, now, shown = []) {
  return tallyUpdate(history, { before, after, shown, now });
}

test('days are local calendar dates; lastDays ends today', () => {
  assert.equal(dayOf(at(5, 0, 0)), '2026-11-05');
  assert.equal(dayOf(at(5, 23, 59)), '2026-11-05');
  assert.deepEqual(lastDays(at(2, 9), 3), ['2026-10-31', '2026-11-01', '2026-11-02']);
});

test('minutes on the site come from attention, whatever the page kind', () => {
  let h = {};
  let s = emptyState();
  let next = onTabPage(s, 1, yt('feed'), 'f', at(5, 9)).state;
  h = step(h, s, next, at(5, 9)); s = next;
  next = onTabAttention(s, 1, true, at(5, 9)).state;
  h = step(h, s, next, at(5, 9)); s = next;
  next = onTick(s, at(5, 9, 1)).state;                 // a minute in the feed
  h = step(h, s, next, at(5, 9, 1)); s = next;
  next = onTabPage(s, 1, yt('item'), 'v', at(5, 9, 4)).state; // three on its way to a video
  h = step(h, s, next, at(5, 9, 4)); s = next;
  next = onTabClosed(s, 1, at(5, 9, 7));               // three watching
  h = step(h, s, next, at(5, 9, 7)); s = next;
  assert.equal(tallyOf(h, '2026-11-05', 'youtube.com').ms, 7 * MIN);
});

test(`one span adds at most ${MAX_SPAN_MINUTES} minutes: a computer asleep is not time on the site`, () => {
  let s = onTabPage(emptyState(), 1, yt('feed'), 'f', at(5, 9)).state;
  s = onTabAttention(s, 1, true, at(5, 23)).state;
  const woke = onTick(s, at(6, 7)).state; // the minute alarm fires on waking, eight hours on
  const h = step({}, s, woke, at(6, 7));
  assert.equal(tallyOf(h, '2026-11-06', 'youtube.com').ms, MAX_SPAN_MINUTES * MIN);
});

test('peaks are written only when a signal rises past today\'s peak', () => {
  let s = onTabPage(emptyState(), 1, yt('item'), 'a', at(5, 9)).state;
  let h = step({}, emptyState(), s, at(5, 9));
  assert.equal(tallyOf(h, '2026-11-05', 'youtube.com').peaks.chain, 1);
  const stale = { ...s, signals: { ...s.signals, 'old.com': { chain: 0, dwellMs: 0, hops: 0, returns: [], lastSeen: 1, runStart: 0 } } };
  const reset = onChosenWindow(stale, at(5, 9, 1), 15);
  const after = step(h, stale, reset, at(5, 9, 1));
  assert.equal(after, h, 'every signal fell: nothing to write');
  assert.ok(!after['2026-11-05'].sites['old.com'], 'no empty tally for a site that only reset');
});

test('a tab without attention spends no time', () => {
  const s = onTabPage(emptyState(), 1, yt('feed'), 'f', at(5, 9)).state;
  const h = step({}, s, onTabClosed(s, 1, at(5, 10)), at(5, 10));
  assert.equal(tallyOf(h, '2026-11-05', 'youtube.com').ms, 0);
});

test('peaks keep the highest value each signal reached that day; a practice does not lower them', () => {
  let h = {};
  let s = emptyState();
  for (let i = 0; i < 5; i++) {
    const next = onTabPage(s, 1, yt('item'), 'v' + i, at(5, 9, i)).state;
    h = step(h, s, next, at(5, 9, i));
    s = next;
  }
  const reset = onChosenWindow(s, at(5, 9, 6), 15);
  h = step(h, s, reset, at(5, 9, 6));
  const t = tallyOf(h, '2026-11-05', 'youtube.com');
  assert.equal(t.peaks.chain, 5);
  assert.deepEqual([t.peaks.dwell, t.peaks.returns, t.peaks.hops], [0, 0, 0]);
});

test('rungs, practices and chosen windows count one each', () => {
  let h = {};
  const s = emptyState();
  h = step(h, s, s, at(5, 9), [{ site: 'x.com', rung: 'whisper' }, { site: 'x.com', rung: 'veil' }]);
  h = step(h, s, s, at(5, 9, 1), [{ site: 'x.com', rung: 'veil' }]);
  h = tallyPractice(h, 'x.com', 'breath', at(5, 9, 2));
  h = tallyPractice(h, 'x.com', 'breath', at(5, 9, 3));
  h = tallyPractice(h, 'x.com', 'journal', at(5, 9, 4));
  h = tallyWindow(h, 'x.com', at(5, 9, 5));
  h = tallyWindow(h, null, at(5, 9, 6));
  const t = tallyOf(h, '2026-11-05', 'x.com');
  assert.deepEqual(t.rungs, { whisper: 1, veil: 2, pause: 0 });
  assert.deepEqual(t.practices, { breath: 2, posture: 0, walk: 0, journal: 1 });
  assert.equal(t.chosenWindows, 1);
  assert.equal(h['2026-11-05'].toolbarWindows, 1, 'a window from the toolbar belongs to no site');
});

test('the day rolls over at local midnight; yesterday stays as it was', () => {
  let h = tallyPractice({}, 'x.com', 'walk', at(5, 23, 59));
  const yesterday = h['2026-11-05'];
  h = tallyPractice(h, 'x.com', 'walk', at(6, 0, 1));
  assert.equal(h['2026-11-05'], yesterday, 'untouched, same object');
  assert.equal(tallyOf(h, '2026-11-05', 'x.com').practices.walk, 1);
  assert.equal(tallyOf(h, '2026-11-06', 'x.com').practices.walk, 1);
});

test(`writing prunes days older than ${KEEP_DAYS}`, () => {
  let h = {};
  for (let d = 1; d <= 30; d++) h = tallyPractice(h, 'x.com', 'walk', at(d, 12));
  assert.equal(Object.keys(h).length, 30);
  h = tallyPractice(h, 'x.com', 'walk', new Date(2026, 11, 1, 12).getTime());
  assert.equal(Object.keys(h).length, KEEP_DAYS);
  assert.ok(!('2026-11-01' in h), 'the oldest day went');
  assert.ok('2026-11-02' in h && '2026-12-01' in h);
});

test('nothing to tally returns the same history', () => {
  const h = {};
  const s = emptyState();
  assert.equal(step(h, s, s, at(5, 9)), h);
});

test('readHistory keeps what it can and drops junk', () => {
  const h = readHistory({
    '2026-11-05': { sites: { 'x.com': { ms: 60000, peaks: { chain: 3, dwell: 'x' }, rungs: { veil: 1 } } }, toolbarWindows: 2 },
    'not a day': {},
  });
  assert.deepEqual(Object.keys(h), ['2026-11-05']);
  const t = h['2026-11-05'].sites['x.com'];
  assert.deepEqual(t, { ...emptyTally(), ms: 60000, peaks: { ...emptyTally().peaks, chain: 3 }, rungs: { ...emptyTally().rungs, veil: 1 } });
  assert.equal(h['2026-11-05'].toolbarWindows, 2);
  assert.deepEqual(readHistory('junk'), {});
  assert.deepEqual(Object.keys(readHistory({ '2026-11-05': { sites: { 'twitter.com': { ms: 1 }, 'x.com': { ms: 2 } } } })['2026-11-05'].sites), ['x.com'], 'twitter.com days, from before it counted as x.com, are dropped');
});

test('kept watching is tallied beside the practices: a mirror, no streaks', () => {
  let h = tallyKeepWatching({}, 'youtube.com', at(5, 10));
  h = tallyKeepWatching(h, 'youtube.com', at(5, 11));
  assert.equal(tallyOf(h, '2026-11-05', 'youtube.com').keptWatching, 2);
  assert.equal(tallyOf(h, '2026-11-05', 'x.com').keptWatching, 0);
  assert.equal(readHistory(h)['2026-11-05'].sites['youtube.com'].keptWatching, 2);
  assert.equal(readHistory({ '2026-11-05': { sites: { 'x.com': { ms: 1 } } } })['2026-11-05'].sites['x.com'].keptWatching, 0, 'older tallies read as none');
  const s = onKeepWatching(emptyState(), 'x.com', at(5, 10));
  assert.equal(s.signals['x.com'].kept, 1, 'the core state keeps the run\'s count per site');
});
