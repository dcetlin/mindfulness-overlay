import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readout, readoutChangesAt } from '../../src/core/readout.js';
import { emptyState, onTabPage, onTabAttention, onTick, onChosenWindow } from '../../src/core/state.js';
import { onArrive, onStay, onPage, afterPractice, emptySignals, runOf } from '../../src/core/signals.js';
import { normalizeSettings } from '../../src/core/settings.js';

const MIN = 60_000;
const T0 = 1_700_000_000_000;
const settings = normalizeSettings({ sites: ['youtube.com', 'x.com'] });

test('one row per watched site: meters against limits, drift, and the rung it would bring', () => {
  let s = emptyState();
  for (let i = 0; i < 6; i++) s = onTabPage(s, 1, { site: 'youtube.com', kind: 'item' }, 'v' + i, T0 + i).state;
  const r = readout(s, settings, T0 + MIN);
  assert.deepEqual(r.sites.map((x) => x.site), ['youtube.com', 'x.com']);
  const yt = r.sites[0];
  assert.deepEqual(yt.meters[0], { signal: 'chain', value: 6, limit: 4 });
  assert.deepEqual([yt.drift, yt.signal, yt.rung], [1.5, 'chain', 'veil']);
  assert.deepEqual([r.sites[1].drift, r.sites[1].rung], [0, null], 'an unseen site reads calm');
  assert.deepEqual(r.sites[1].meters.map((m) => m.limit), [15, 15, 6, 4], "x.com's meters read x.com's own limits");
  assert.equal(r.chosenUntil, 0);
});

test('a chosen window shows when it ends', () => {
  const s = onChosenWindow(emptyState(), T0, 15);
  assert.equal(readout(s, settings, T0 + 5 * MIN).chosenUntil, T0 + 15 * MIN);
  assert.equal(readout(s, settings, T0 + 15 * MIN).chosenUntil, 0);
});

test('the readout knows the next moment it changes on its own', () => {
  let s = onTabPage(emptyState(), 1, { site: 'x.com', kind: 'feed' }, 'f', T0).state;
  s = onTabAttention(s, 1, true, T0).state;               // a return at T0, seen at T0
  assert.equal(readoutChangesAt(s, settings, T0 + MIN), T0 + 10 * MIN, 'a rest arrives first');
  assert.equal(readoutChangesAt(s, settings, T0 + 11 * MIN), T0 + 60 * MIN, 'then the return rolls off');
  assert.equal(readoutChangesAt(s, settings, T0 + 61 * MIN), 0, 'then nothing');
  s = onChosenWindow(s, T0 + MIN, 5);
  assert.equal(readoutChangesAt(s, settings, T0 + 2 * MIN), T0 + 6 * MIN, 'a window ending comes first');
});

test('the run: since the last rest; a practice is not a rest; ten minutes away is', () => {
  assert.deepEqual(runOf(emptySignals(), T0), { phase: 'unseen' });
  let s = onArrive(emptySignals(), T0);
  s = onStay(s, 20 * MIN, 'feed', T0 + 20 * MIN);
  assert.deepEqual(runOf(s, T0 + 21 * MIN), { phase: 'running', since: T0 });
  s = afterPractice(s);
  assert.deepEqual(runOf(s, T0 + 22 * MIN), { phase: 'running', since: T0 });
  assert.deepEqual(runOf(s, T0 + 31 * MIN), { phase: 'resting', since: T0 + 20 * MIN });
  // Back after the rest: a new run.
  s = onArrive(s, T0 + 40 * MIN);
  assert.deepEqual(runOf(s, T0 + 45 * MIN), { phase: 'running', since: T0 + 40 * MIN });
  // A page alone, in a background tab, starts no run.
  assert.equal(onPage(emptySignals(), 'item', T0).runStart, 0);
});

test('the run starts with the first attention through the core state', () => {
  let s = onTabPage(emptyState(), 1, { site: 'x.com', kind: 'feed' }, 'f', T0).state;
  s = onTabAttention(s, 1, true, T0 + MIN).state;
  s = onTick(s, T0 + 3 * MIN).state;
  assert.deepEqual(readout(s, settings, T0 + 3 * MIN).sites[1].run, { phase: 'running', since: T0 + MIN });
});

test('a rest before a chosen window ends the run, though nothing counts inside the window', () => {
  let s = onTabPage(emptyState(), 1, { site: 'x.com', kind: 'feed' }, 'f', T0).state;
  s = onTabAttention(s, 1, true, T0).state;
  s = onTabAttention(s, 1, false, T0 + 20 * MIN).state; // away for hours
  const later = T0 + 5 * 60 * MIN;
  s = onChosenWindow(s, later, 15);
  s = onTabAttention(s, 1, true, later + MIN).state;
  assert.deepEqual(readout(s, settings, later + 2 * MIN).sites[1].run, { phase: 'running', since: later + MIN });
});
