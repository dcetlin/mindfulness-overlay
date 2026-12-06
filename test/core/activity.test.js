// Activity: what a change of the core state means as events, and how a day
// of them is bounded.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, scrollEvent, scrolledOn, addToDay, readDay, activityExport, DAY_MAX, SCROLL_LATE_MS } from '../../src/core/activity.js';
import { emptyState, onTabPage, onTabAttention, onTabClosed, onRungShown, onPractice, onTick } from '../../src/core/state.js';
import { REST_MINUTES, GLANCE_SECONDS, MAX_SPAN_MINUTES } from '../../src/core/vocabulary.js';

const MIN = 60_000;
const T0 = 1_700_000_000_000;
const x = (kind = 'feed') => ({ site: 'x.com', kind });
const yt = (kind = 'feed') => ({ site: 'youtube.com', kind });

/** The events one step makes. */
function step(before, change, now, extra = {}) {
  const after = change(before);
  return { after, events: eventsOf({ before, after, shown: [], now, ...extra }) };
}

test('a page coming in front of you is an arrive: its kind, the site before it, and the gap', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  s = onTabAttention(s, 1, false, T0 + 2 * MIN).state;
  const r = step(s, (b) => onTabAttention(onTabPage(b, 2, yt('item'), 'v', T0 + 3 * MIN).state, 2, true, T0 + 3 * MIN).state, T0 + 3 * MIN);
  assert.deepEqual(r.events, [{ at: T0 + 3 * MIN, site: 'youtube.com', kind: 'arrive', page: 'item', from: 'x.com', gapMs: MIN }]);
});

test('a new page in the tab you are looking at is an arrive straight from the same site; a tick is nothing', () => {
  const s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  const r = step(s, (b) => onTabPage(b, 1, x('item'), 'p1', T0 + 5000).state, T0 + 5000);
  assert.deepEqual(r.events, [{ at: T0 + 5000, site: 'x.com', kind: 'arrive', page: 'item', from: 'x.com', gapMs: 0 }]);
  assert.deepEqual(step(r.after, (b) => onTick(b, T0 + MIN).state, T0 + MIN).events, []);
});

test('a page loading in a background tab is no arrive until you look at it', () => {
  const r = step(emptyState(), (b) => onTabPage(b, 1, yt(), 'h', T0).state, T0);
  assert.deepEqual(r.events, []);
});

test('the first arrive after a rest away from every watched site logs the rest, from when you left', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  s = onTabClosed(s, 1, T0 + MIN);
  const back = T0 + MIN + REST_MINUTES * MIN + 5000;
  const r = step(s, (b) => onTabAttention(onTabPage(b, 2, yt(), 'h', back).state, 2, true, back).state, back);
  assert.deepEqual(r.events.map((e) => e.kind), ['rest', 'arrive']);
  assert.equal(/** @type {any} */ (r.events[0]).since, T0 + MIN);
});

test('a stretch of attention ending is one focus event, as long as the stretch, ticks and all', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  s = onTick(s, T0 + MIN).state;
  s = onTick(s, T0 + 2 * MIN).state;
  const r = step(s, (b) => onTabAttention(b, 1, false, T0 + 2 * MIN + 30_000).state, T0 + 2 * MIN + 30_000);
  assert.deepEqual(r.events, [{ at: T0 + 2 * MIN + 30_000, site: 'x.com', kind: 'focus', ms: 2 * MIN + 30_000 }]);
});

test('rungs drawn are logged, with their signal, or as owed', () => {
  const s = emptyState();
  const events = eventsOf({
    before: s, after: s, now: T0,
    shown: [
      { site: 'x.com', rung: 'veil', signal: 'chain', value: 5, owed: null },
      { site: 'youtube.com', rung: 'pause', signal: null, value: null, owed: { rung: 'veil', site: 'x.com', since: T0 } },
    ],
  });
  assert.deepEqual(events, [
    { at: T0, site: 'x.com', kind: 'rung', rung: 'veil', signal: 'chain', value: 5, owed: false },
    { at: T0, site: 'youtube.com', kind: 'rung', rung: 'pause', signal: null, value: null, owed: true },
  ]);
});

test('an answer says how, and how long after the rung was drawn', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  s = onRungShown(s, 1, 'veil', T0 + 1000);
  const answered = eventsOf({ before: s, after: onPractice(s), shown: [], answer: { tabId: 1, how: 'posture' }, now: T0 + 9000 });
  assert.deepEqual(answered, [{ at: T0 + 9000, site: 'x.com', kind: 'answer', rung: 'veil', how: 'posture', ms: 8000 }]);
});

test('a breath passed hands free says so on its answer; one held does not carry the field at all', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  s = onRungShown(s, 1, 'pause', T0 + 1000);
  const latched = eventsOf({ before: s, after: onPractice(s), shown: [], answer: { tabId: 1, how: 'breath', latched: true }, now: T0 + 9000 });
  assert.deepEqual(latched, [{ at: T0 + 9000, site: 'x.com', kind: 'answer', rung: 'pause', how: 'breath', ms: 8000, latched: true }]);
  const held = eventsOf({ before: s, after: onPractice(s), shown: [], answer: { tabId: 1, how: 'breath' }, now: T0 + 9000 });
  assert.ok(!('latched' in held[0]), 'absent, not false');
});

/** A veil seen on x.com in tab 1, drawn at T0 + 1000. */
function veiled() {
  const s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  return onRungShown(s, 1, 'veil', T0 + 1000);
}
const dodges = (events) => events.filter((e) => e.kind === 'answer' && e.how === 'dodged');

test('looking away is a dodge once it stands, logged at when you left; a glance back is none', () => {
  const away = step(veiled(), (b) => onTabAttention(b, 1, false, T0 + 4000).state, T0 + 4000);
  assert.deepEqual(dodges(away.events), [], 'not yet: it may be a glance');

  const glance = step(away.after, (b) => onTabAttention(b, 1, true, T0 + 9000).state, T0 + 9000);
  assert.deepEqual(dodges(glance.events), [], 'back within ten seconds: no dodge');

  const back = T0 + 4000 + GLANCE_SECONDS * 1000;
  const late = step(away.after, (b) => onTabAttention(b, 1, true, back).state, back);
  assert.deepEqual(dodges(late.events), [{ at: T0 + 4000, site: 'x.com', kind: 'answer', rung: 'veil', how: 'dodged', ms: 3000 }]);
});

test('looking away, then another watched tab, then an answer there: the dodge, at when you left, and the answer', () => {
  const away = step(veiled(), (b) => onTabAttention(b, 1, false, T0 + 4000).state, T0 + 4000).after;
  const yt2 = onTabPage(away, 2, yt(), 'h', T0 + 5000).state;
  const r = step(yt2, (b) => onTabAttention(b, 2, true, T0 + 5000).state, T0 + 5000);
  assert.deepEqual(dodges(r.events), [], 'not yet: tab 1 could still be back within a glance');
  const a = eventsOf({ before: r.after, after: onPractice(r.after), shown: [], answer: { tabId: 2, how: 'breath' }, now: T0 + 40_000 });
  assert.deepEqual(a, [
    { at: T0 + 4000, site: 'x.com', kind: 'answer', rung: 'veil', how: 'dodged', ms: 3000 },
    { at: T0 + 40_000, site: 'x.com', kind: 'answer', rung: 'veil', how: 'breath', ms: null },
  ]);
});

test('another watched tab taking attention straight from the rung: a dodge once it stands, at when it was left', () => {
  const s = onTabPage(veiled(), 2, yt(), 'h', T0 + 2000).state;
  const r = step(s, (b) => onTabAttention(b, 2, true, T0 + 3000).state, T0 + 3000);
  assert.deepEqual(dodges(r.events), []);
  const closed = step(r.after, (b) => onTabClosed(b, 1, T0 + 20_000), T0 + 20_000);
  assert.deepEqual(dodges(closed.events), [{ at: T0 + 3000, site: 'x.com', kind: 'answer', rung: 'veil', how: 'dodged', ms: 2000 }]);
});

test('closing the tab with the rung in front of you is a dodge at once; a page changing under its cover is not, and answering it after is one answer', () => {
  const closed = step(veiled(), (b) => onTabClosed(b, 1, T0 + 3000), T0 + 3000);
  assert.deepEqual(dodges(closed.events), [{ at: T0 + 3000, site: 'x.com', kind: 'answer', rung: 'veil', how: 'dodged', ms: 2000 }]);
  const moved = step(veiled(), (b) => onTabPage(b, 1, x('item'), 'p', T0 + 3000).state, T0 + 3000);
  assert.deepEqual(dodges(moved.events), []);
  const a = eventsOf({ before: moved.after, after: onPractice(moved.after), shown: [], answer: { tabId: 1, how: 'breath' }, now: T0 + 9000 });
  assert.deepEqual(a.map((e) => e.how), ['breath']);
});

test('an answer from the toolbar finds its rung: the one in front of you, else the one left last', () => {
  const s = veiled();
  const inFront = eventsOf({ before: s, after: onPractice(s), shown: [], answer: { tabId: null, how: 'chosen' }, now: T0 + 5000 });
  assert.deepEqual(inFront, [{ at: T0 + 5000, site: 'x.com', kind: 'answer', rung: 'veil', how: 'chosen', ms: 4000 }]);
  const away = onTabAttention(s, 1, false, T0 + 3000).state; // the popup takes focus
  const fromPopup = eventsOf({ before: away, after: onPractice(away), shown: [], answer: { tabId: null, how: 'chosen' }, now: T0 + 5000 });
  assert.deepEqual(fromPopup, [{ at: T0 + 5000, site: 'x.com', kind: 'answer', rung: 'veil', how: 'chosen', ms: 4000 }], 'no dodge for the rung it answers');
});

test('another site in the same tab ends the stretch on the first: focus is each site\'s own', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  s = onTick(s, T0 + MIN).state;
  const r = step(s, (b) => onTabPage(b, 1, yt(), 'h', T0 + 90_000).state, T0 + 90_000);
  assert.deepEqual(r.events.filter((e) => e.kind === 'focus'), [{ at: T0 + 90_000, site: 'x.com', kind: 'focus', ms: 90_000 }]);
  const later = step(r.after, (b) => onTabAttention(b, 1, false, T0 + 150_000).state, T0 + 150_000);
  assert.deepEqual(later.events.filter((e) => e.kind === 'focus'), [{ at: T0 + 150_000, site: 'youtube.com', kind: 'focus', ms: 60_000 }]);
});

test('the computer asleep with a page in front: the stretch ends at the cap, then a rest and an arrive', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  s = onTick(s, T0 + MIN).state;
  const wake = T0 + MIN + 8 * 60 * MIN;
  const r = step(s, (b) => onTick(b, wake).state, wake);
  const capEnd = T0 + MIN + MAX_SPAN_MINUTES * MIN;
  assert.deepEqual(r.events, [
    { at: wake, site: 'x.com', kind: 'focus', ms: capEnd - T0 },
    { at: wake, site: null, kind: 'rest', since: capEnd },
    { at: wake, site: 'x.com', kind: 'arrive', page: 'feed', from: 'x.com', gapMs: wake - capEnd },
  ]);
});

test('an answer to what was owed, from a tab that shows nothing, names the owed rung and its site', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  s = onRungShown(s, 1, 'veil', T0);
  s = onTabClosed(s, 1, T0 + 1000);
  const events = eventsOf({ before: s, after: onPractice(s), shown: [], answer: { tabId: null, how: 'chosen' }, now: T0 + 2000 });
  assert.deepEqual(events, [{ at: T0 + 2000, site: 'x.com', kind: 'answer', rung: 'veil', how: 'chosen', ms: null }]);
  assert.deepEqual(eventsOf({ before: emptyState(), after: emptyState(), shown: [], answer: { tabId: null, how: 'chosen' }, now: T0 }), [], 'nothing up, nothing owed: no answer');
});

test('scroll is screen-heights to one decimal; nothing for none or for junk', () => {
  assert.deepEqual(scrollEvent('x.com', 12.345, 60_004, T0), { at: T0, site: 'x.com', kind: 'scroll', screens: 12.3, ms: 60_000 });
  assert.deepEqual(scrollEvent('x.com', 2, 17_400, T0), { at: T0, site: 'x.com', kind: 'scroll', screens: 2, ms: 17_000 }, 'a minute cut short says how long');
  assert.equal(scrollEvent('x.com', 0, 60_000, T0), null);
  assert.equal(scrollEvent('x.com', 0.04, 60_000, T0), null);
  assert.equal(scrollEvent('x.com', -3, 60_000, T0), null);
  assert.equal(scrollEvent('x.com', NaN, 60_000, T0), null);
  assert.equal(scrollEvent('x.com', '5', 60_000, T0), null);
  assert.equal(scrollEvent('x.com', 5, undefined, T0), null);
});

test('no event carries anything but times, sites, kinds and counts: every field is one of a known few', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'secret-key', T0).state, 1, true, T0).state;
  s = onRungShown(s, 1, 'veil', T0);
  const events = [
    ...eventsOf({ before: emptyState(), after: s, shown: [{ site: 'x.com', rung: 'veil', signal: 'chain', value: 5, owed: null }], now: T0 }),
    ...eventsOf({ before: s, after: onTabClosed(s, 1, T0 + 1000), shown: [], now: T0 + 1000 }),
  ];
  assert.ok(events.length >= 3);
  assert.ok(!JSON.stringify(events).includes('secret-key'), 'the page key stays out');
  const FIELDS = new Set(['at', 'site', 'kind', 'page', 'from', 'gapMs', 'rung', 'signal', 'value', 'owed', 'how', 'ms', 'since', 'screens']);
  const SITES = new Set(['x.com', 'youtube.com', null]);
  for (const e of events) {
    for (const [k, v] of Object.entries(e)) {
      assert.ok(FIELDS.has(k), `field ${k}`);
      assert.ok(typeof v !== 'string' || SITES.has(v) || /^[a-z]+$/.test(v), `${k}: ${v} is a site or a plain word`);
    }
  }
});

test('a scroll report just after a page change is about the page before it', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  s = onTabPage(s, 1, x('item'), 'p', T0 + 5000).state;
  assert.equal(scrolledOn(s.tabs[1], T0 + 5200), 'feed');
  assert.equal(scrolledOn(s.tabs[1], T0 + 5000 + SCROLL_LATE_MS), 'item');
});

test('waking to a page change in the same tab: the stretch was cut at the sleep, and the rest is logged', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  const wake = T0 + 8 * 60 * MIN;
  const r = step(s, (b) => onTabPage(b, 1, x('item'), 'p', wake).state, wake);
  const capEnd = T0 + MAX_SPAN_MINUTES * MIN;
  assert.deepEqual(r.events.filter((e) => e.kind !== 'focus'), [
    { at: wake, site: null, kind: 'rest', since: capEnd },
    { at: wake, site: 'x.com', kind: 'arrive', page: 'item', from: 'x.com', gapMs: wake - capEnd },
  ]);
  assert.equal(r.after.tabs[1].stretch, wake, 'a new stretch');
});

test('waking and going straight to another watched tab: the rest is logged', () => {
  let s = onTabAttention(onTabPage(emptyState(), 1, x(), 'home', T0).state, 1, true, T0).state;
  s = onTabPage(s, 2, yt(), 'h', T0).state;
  const wake = T0 + 8 * 60 * MIN;
  const r = step(s, (b) => onTabAttention(b, 2, true, wake).state, wake);
  const capEnd = T0 + MAX_SPAN_MINUTES * MIN;
  assert.deepEqual(r.events.filter((e) => e.kind === 'rest' || e.kind === 'arrive'), [
    { at: wake, site: null, kind: 'rest', since: capEnd },
    { at: wake, site: 'youtube.com', kind: 'arrive', page: 'feed', from: 'x.com', gapMs: wake - capEnd },
  ]);
  assert.deepEqual(r.events.find((e) => e.kind === 'focus'), { at: wake, site: 'x.com', kind: 'focus', ms: MAX_SPAN_MINUTES * MIN });
});

test('a day keeps at most DAY_MAX events, and counts the rest', () => {
  const e = (i) => ({ at: T0 + i, site: 'x.com', kind: 'scroll', screens: 1 });
  let day = addToDay(undefined, Array.from({ length: DAY_MAX - 1 }, (_, i) => e(i)));
  assert.equal(day.events.length, DAY_MAX - 1);
  day = addToDay(day, [e(1), e(2), e(3)]);
  assert.equal(day.events.length, DAY_MAX);
  assert.equal(day.dropped, 2);
  assert.deepEqual(readDay({ events: [e(1), null, { at: 'x' }, { kind: 'arrive' }], dropped: -1 }), { events: [e(1)], dropped: 0 });
});

test('the export is every event in order, with settings and history, and nothing else', () => {
  const file = activityExport({
    activity: {
      '2026-12-02': { events: [{ at: 2, site: 'x.com', kind: 'scroll', screens: 1 }], dropped: 0 },
      '2026-12-01': { events: [{ at: 1, site: 'x.com', kind: 'scroll', screens: 2 }], dropped: 4 },
    },
    settings: { holdSeconds: 15 },
    history: {},
    now: T0,
  });
  assert.deepEqual(file.events.map((e) => e.at), [1, 2]);
  assert.deepEqual(file.dropped, { '2026-12-01': 4 });
  assert.deepEqual(Object.keys(file).sort(), ['dropped', 'events', 'exported', 'history', 'settings']);
});
