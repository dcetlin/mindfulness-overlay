// The owed rung: a veil or pause seen and left without an answer follows
// you to every watched page, one step higher, until an answer or a rest.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, readState, onTabPage, onTabAttention, onTabClosed, onPractice, onChosenWindow, onKeepWatching,
  onRungShown, owedDue, owedNow, forgetRested, withoutCovers, onFreshPage,
} from '../../src/core/state.js';
import { stepUp, higher, owedLine } from '../../src/core/drift.js';
import { cueFor } from '../../src/core/cue.js';
import { DEFAULT_SETTINGS } from '../../src/core/settings.js';
import { REST_MINUTES, GLANCE_SECONDS } from '../../src/core/vocabulary.js';

const MIN = 60_000;
const T0 = 1_700_000_000_000;
const x = (kind = 'feed') => ({ site: 'x.com', kind });
const yt = (kind = 'feed') => ({ site: 'youtube.com', kind });

/** Tab 1 on x.com with attention, and a veil drawn on it. */
function veiledX(now = T0) {
  let state = onTabPage(emptyState(), 1, x(), 'home', now).state;
  state = onTabAttention(state, 1, true, now).state;
  return onRungShown(state, 1, 'veil', T0);
}

test('a rung steps up one: veil to pause, and the pause stays the pause', () => {
  assert.equal(stepUp('veil'), 'pause');
  assert.equal(stepUp('pause'), 'pause');
  assert.equal(higher('veil', 'pause'), 'pause');
  assert.equal(higher('pause', 'veil'), 'pause');
  assert.equal(higher(null, 'veil'), 'veil');
});

test('a veil drawn on a tab with attention is up and seen; nothing is owed while it stays', () => {
  const state = veiledX();
  assert.deepEqual(state.tabs[1].up, { rung: 'veil', seen: true, at: T0 });
  assert.equal(state.owed, null);
  assert.equal(owedDue(state, 1, T0 + 1000).governs, false);
});

test('focusing away from a veil leaves it: it is owed, and the next watched page, on another site, opens on the pause', () => {
  let state = veiledX();
  state = onTabAttention(state, 1, false, T0 + 4000).state;
  assert.deepEqual(state.owed, { rung: 'veil', site: 'x.com', since: T0 + 4000 });
  assert.equal(state.tabs[1].up?.rung, 'veil', 'its cover is still on the page');
  assert.equal(state.tabs[1].up?.seen, false, 'unseen');

  state = onTabPage(state, 2, yt('item'), 'v1', T0 + 5000).state;
  state = onTabAttention(state, 2, true, T0 + 5000).state;
  const due = owedDue(state, 2, T0 + 5000);
  assert.equal(due.governs, true);
  assert.equal(due.show, 'pause', 'youtube.com\'s own drift is zero; the owed rung opens anyway');
  assert.equal(owedLine(due.owed), 'the veil on x.com, left unanswered');
});

test('another watched tab coming in front of you leaves the veil, even before the veiled tab says it lost attention', () => {
  let state = veiledX();
  state = onTabPage(state, 2, yt(), 'home', T0 + 3000).state; // opened in the background
  assert.equal(state.owed, null, 'a page loading where you aren\'t looking leaves nothing');
  assert.equal(owedDue(state, 2, T0 + 3000).show, null, 'and is shown nothing until it is in front of you');
  state = onTabAttention(state, 2, true, T0 + 4000).state; // its report first; tab 1's comes later
  assert.equal(state.owed?.rung, 'veil');
  assert.equal(owedDue(state, 2, T0 + 4000).show, 'pause');
});

test('a page changing in a background tab (autoplay) leaves no veil you are looking at', () => {
  let state = onTabPage(emptyState(), 2, yt('item'), 'v1', T0).state; // music, in the background
  state = onTabPage(state, 1, x(), 'home', T0).state;
  state = onTabAttention(state, 1, true, T0).state;
  state = onRungShown(state, 1, 'veil', T0);
  state = onTabPage(state, 2, yt('item'), 'v2', T0 + 60_000).state;
  assert.equal(state.owed, null);
  assert.equal(state.tabs[1].up?.rung, 'veil');
});

test('closing the veiled tab leaves it; the same site, opened again, opens on the pause', () => {
  let state = onTabClosed(veiledX(), 1, T0 + 2000);
  assert.equal(state.owed?.site, 'x.com');
  state = onTabPage(state, 3, x(), 'home', T0 + 3000).state;
  state = onTabAttention(state, 3, true, T0 + 3000).state;
  assert.equal(owedDue(state, 3, T0 + 3000).show, 'pause');
});

test('going to another page in the veiled tab, or off the watched sites, leaves it', () => {
  const moved = onTabPage(veiledX(), 1, x('item'), 'post', T0 + 2000).state;
  assert.equal(moved.owed?.rung, 'veil');
  assert.equal(owedDue(moved, 1, T0 + 2000).show, 'pause', 'the new page in the same tab opens on the pause');
  const off = onTabPage(veiledX(), 1, null, '', T0 + 2000).state;
  assert.equal(off.owed?.rung, 'veil');
});

test('a veil drawn in a tab that never had attention was never in front of anyone: leaving it owes nothing', () => {
  let state = onTabPage(emptyState(), 1, x('item'), 'p', T0).state; // a background tab
  state = onRungShown(state, 1, 'veil', T0);
  assert.deepEqual(state.tabs[1].up, { rung: 'veil', seen: false, at: T0 });
  state = onTabPage(state, 2, x('item'), 'q', T0 + 1000).state;
  state = onTabAttention(state, 2, true, T0 + 1000).state;
  assert.equal(state.owed, null);
  assert.deepEqual(state.tabs[1].up, { rung: 'veil', seen: false, at: T0 }, 'still drawn, still unseen');
  state = onTabAttention(state, 1, true, T0 + 2000).state; // now you look at it
  state = onTabAttention(state, 1, false, T0 + 3000).state; // and leave it
  assert.equal(state.owed?.rung, 'veil', 'once seen, leaving it is owed');
});

test('attention is one tab\'s at a time: the tab you left loses it even if it never says so, and is sent nothing', () => {
  let state = veiledX();
  state = onTabPage(state, 2, yt(), 'h', T0 + 1000).state;
  state = onTabAttention(state, 2, true, T0 + 2000).state; // tab 1 never reports
  assert.equal(state.tabs[1].since, null);
  assert.equal(state.owed?.rung, 'veil');
  assert.equal(owedDue(state, 1, T0 + 2000).show, null, 'the tab you left, out of sight, draws nothing');
  assert.equal(owedDue(state, 2, T0 + 2000).show, 'pause');
  assert.equal(onTabAttention(state, 1, false, T0 + 3000).state, state, 'its late report changes nothing');
});

test('back to the tab whose veil you left, past a glance: it steps up to the pause there; a pause left is not sent again', () => {
  const away = GLANCE_SECONDS * 1000;
  let state = onTabAttention(veiledX(), 1, false, T0 + 1000).state;
  state = onTabAttention(state, 1, true, T0 + 1000 + away).state;
  assert.equal(owedDue(state, 1, T0 + 1000 + away).show, 'pause');
  state = onRungShown(state, 1, 'pause', T0);
  state = onTabAttention(state, 1, false, T0 + 2000 + away).state;
  assert.equal(state.owed?.rung, 'pause');
  state = onTabAttention(state, 1, true, T0 + 2000 + 2 * away).state;
  assert.equal(owedDue(state, 1, T0 + 2000 + 2 * away).show, null, 'its pause is still there');
  assert.equal(state.tabs[1].up?.seen, true);
});

test('a glance away and back to the same tab leaves nothing: the address bar, a notification, a look at another window', () => {
  let state = onTabAttention(veiledX(), 1, false, T0 + 1000).state;
  assert.equal(state.owed?.rung, 'veil', 'owed while away');
  state = onTabAttention(state, 1, true, T0 + 1000 + GLANCE_SECONDS * 1000 - 1).state;
  assert.equal(state.owed, null, 'back within a glance: nothing owed');
  assert.deepEqual(state.tabs[1].up, { rung: 'veil', seen: true, at: T0 });
});

test('a glance takes back only its own leaving: what was owed before stays, and a pause drawn elsewhere meanwhile is owed', () => {
  // Owed from before: a pause left on youtube.com, past a glance.
  let state = onTabPage(emptyState(), 2, yt(), 'h', T0).state;
  state = onRungShown(onTabAttention(state, 2, true, T0).state, 2, 'pause');
  state = onTabClosed(state, 2, T0 + 1000);
  state = onRungShown(onTabAttention(onTabPage(state, 1, x(), 'h', T0 + 2000).state, 1, true, T0 + 2000).state, 1, 'pause', T0);
  state = onTabAttention(state, 1, false, T0 + 3000).state;
  state = onTabAttention(state, 1, true, T0 + 4000).state;
  assert.deepEqual(state.owed, { rung: 'pause', site: 'youtube.com', since: T0 + 1000 }, 'the glance took back only its own');

  // Away to another watched tab, which draws the pause; back within a glance: the pause there was left.
  state = onTabAttention(veiledX(T0 + 20_000), 1, false, T0 + 21_000).state;
  state = onTabAttention(onTabPage(state, 3, yt(), 'h', T0 + 21_000).state, 3, true, T0 + 21_000).state;
  state = onRungShown(state, 3, 'pause', T0);
  state = onTabAttention(state, 1, true, T0 + 23_000).state;
  assert.equal(state.owed?.rung, 'pause');
  assert.equal(state.owed?.site, 'youtube.com');
});

test('after a rest, the veil still on the page is still up: leave it again, and it is owed again', () => {
  const owing = onTabAttention(veiledX(), 1, false, T0 + 1000).state;
  const back = T0 + 1000 + 30 * MIN;
  let state = forgetRested(owing, onTabAttention(owing, 1, true, back).state, back);
  assert.equal(state.owed, null);
  assert.equal(state.tabs[1].up?.seen, true);
  state = onTabAttention(state, 1, false, back + 1000).state;
  assert.equal(state.owed?.rung, 'veil');
});

test('a self-reload takes every cover off its page', () => {
  const tabs = onRungShown(onTabAttention(onTabPage(emptyState(), 1, x(), 'h', T0).state, 1, true, T0).state, 1, 'pause').tabs;
  assert.equal(withoutCovers(tabs)[1].up, null);
  assert.equal(withoutCovers(tabs)[1].site, 'x.com');
});

test('attention arriving on a tab that shows a veil makes it seen', () => {
  let state = onTabPage(emptyState(), 1, x('item'), 'p', T0).state;
  state = onRungShown(state, 1, 'veil', T0);
  state = onTabAttention(state, 1, true, T0 + 1000).state;
  assert.equal(state.tabs[1].up?.seen, true);
  state = onTabAttention(state, 1, false, T0 + 2000).state;
  assert.equal(state.owed?.rung, 'veil');
});

test('a pause left is owed as the pause; a veil left after it lowers neither the rung nor moves its site', () => {
  let state = onTabPage(emptyState(), 1, x(), 'h', T0).state;
  state = onTabAttention(state, 1, true, T0).state;
  state = onRungShown(state, 1, 'pause', T0);
  state = onTabAttention(state, 1, false, T0 + 1000).state;
  assert.equal(state.owed?.rung, 'pause');
  state = onTabPage(state, 2, yt(), 'h', T0 + 2000).state;
  state = onTabAttention(state, 2, true, T0 + 2000).state;
  state = onRungShown(state, 2, 'veil', T0);
  state = onTabAttention(state, 2, false, T0 + 3000).state;
  assert.equal(state.owed?.rung, 'pause');
  assert.equal(state.owed?.site, 'x.com', 'the line names the rung that was left, where it was');
});

test('while owed, a tab already showing the pause is not sent it again; the owed rung governs', () => {
  let state = onTabAttention(veiledX(), 1, false, T0 + 1000).state;
  state = onTabPage(state, 2, yt(), 'h', T0 + 2000).state;
  state = onTabAttention(state, 2, true, T0 + 2000).state;
  state = onRungShown(state, 2, 'pause', T0);
  const again = owedDue(state, 2, T0 + 3000);
  assert.equal(again.governs, true);
  assert.equal(again.show, null);
});

test('an answer on any tab clears it: a practice, a chosen window, Keep watching', () => {
  const owing = onTabAttention(veiledX(), 1, false, T0 + 1000).state;
  for (const answer of [
    (s) => onPractice(s),
    (s) => onChosenWindow(s, T0 + 2000, 15),
    (s) => onKeepWatching(s, 'youtube.com', T0 + 2000),
  ]) {
    const after = answer(onRungShown(onTabAttention(onTabPage(owing, 2, yt(), 'h', T0 + 2000).state, 2, true, T0 + 2000).state, 2, 'pause', T0));
    assert.equal(after.owed, null);
    assert.equal(after.tabs[2].up, null, 'no rung still up can be left after an answer');
    assert.equal(owedDue(after, 2, T0 + 3000).governs, false);
  }
});

test('coming back to a tab you left, after a rest, finds nothing owed: the rest is measured from before the return', () => {
  const owing = onTabAttention(veiledX(), 1, false, T0 + 1000).state;
  const back = T0 + 1000 + 30 * MIN;
  const returned = onTabAttention(owing, 1, true, back).state;
  assert.ok(owedNow(returned, back), 'the return itself marks the site seen');
  const settled = forgetRested(owing, returned, back);
  assert.equal(settled.owed, null);
  assert.equal(owedDue(settled, 1, back).governs, false);
  const soon = T0 + 1000 + 5 * MIN;
  assert.ok(forgetRested(owing, onTabAttention(owing, 1, true, soon).state, soon).owed, 'five minutes is no rest');
});

test('a rest away from every watched site clears it, by the signals\' rest rule', () => {
  const owing = onTabClosed(veiledX(), 1, T0 + 1000);
  const rested = T0 + 1000 + REST_MINUTES * MIN;
  assert.ok(owedNow(owing, rested - 1), 'a moment short of a rest, still owed');
  assert.equal(owedNow(owing, rested), null);
  const due = owedDue(owing, 1, rested);
  assert.equal(due.governs, false);
  assert.equal(due.state.owed, null, 'a rested owed rung is dropped');
});

test('attention on a watched site since it was left keeps a rest from starting', () => {
  let state = onTabClosed(veiledX(), 1, T0 + 1000);
  state = onTabPage(state, 2, yt(), 'h', T0 + 6 * MIN).state;
  state = onTabAttention(state, 2, true, T0 + 6 * MIN).state;
  assert.ok(owedNow(state, T0 + 1000 + REST_MINUTES * MIN), 'six minutes in, attention came back; ten from leaving is no rest');
});

test('the owed rung survives the worker: it is read back from storage, and junk is not', () => {
  const owed = { rung: 'veil', site: 'x.com', since: T0 };
  assert.deepEqual(readState({ owed }).owed, owed);
  assert.equal(readState({ owed: { rung: 'whisper', site: 'x.com', since: T0 } }).owed, null);
  assert.equal(readState({ owed: { rung: 'veil', site: 'twitter.com', since: T0 } }).owed, null);
  assert.equal(readState({ owed: 'veil' }).owed, null);
  assert.equal(readState({}).owed, null);
});

test('an owed cue says so honestly in its quiet line; the top-rung setting still applies', () => {
  const words = { pause: ['A pause of my own.'] };
  const { cue } = cueFor({
    rung: 'pause', signal: 'chain', value: 0, owed: { rung: 'veil', site: 'x.com' }, words, rotation: {},
    settings: { ...DEFAULT_SETTINGS, topRung: 'invite' },
  });
  assert.equal(cue.signalLine, 'the veil on x.com, left unanswered');
  assert.equal(cue.phrase, 'A pause of my own.');
  assert.equal(cue.topRung, 'invite');
});

test('in-page navigation under a pause owes it, and keeps it up: the cover is still on the page, so it is not sent again', () => {
  let state = onRungShown(onTabAttention(onTabPage(emptyState(), 1, x(), 'h', T0).state, 1, true, T0).state, 1, 'pause', T0);
  state = onTabPage(state, 1, x(), 'back', T0 + 1000).state; // Back, under the cover
  assert.equal(state.owed?.rung, 'pause');
  assert.deepEqual(state.tabs[1].up, { rung: 'pause', seen: true, at: T0 });
  assert.equal(owedDue(state, 1, T0 + 1000).show, null);
});

test('a fresh page (a new document) has no cover: a seen rung on it is owed and no longer up', () => {
  let state = onRungShown(onTabAttention(onTabPage(emptyState(), 1, x(), 'h', T0).state, 1, true, T0).state, 1, 'pause', T0);
  state = onFreshPage(state, 1, T0 + 1000);
  assert.equal(state.tabs[1].up, null);
  assert.equal(state.owed?.rung, 'pause');
  assert.equal(owedDue(state, 1, T0 + 1000).show, 'pause', 'so the reloaded page is sent it again');
  assert.equal(onFreshPage(state, 1, T0 + 2000), state, 'nothing up: nothing changes');
});

test('a rest is forgotten only when the change left nothing of its own', () => {
  const owing = onTabClosed(veiledX(), 1, T0 + 1000);
  const later = T0 + 1000 + 30 * MIN;
  let fresh = onTabPage(owing, 2, yt(), 'h', later).state;
  fresh = onRungShown(onTabAttention(fresh, 2, true, later).state, 2, 'veil', T0);
  const leftAgain = onTabClosed(fresh, 2, later + 1000);
  const settled = forgetRested(owing, leftAgain, later + 1000);
  assert.deepEqual(settled.owed, { rung: 'veil', site: 'youtube.com', since: later + 1000 }, 'the new leaving stands');
});

