// Activity: a log of what happened, in order, so routes can be seen and not
// just daily totals. Which site leads to which, how a rung is answered and
// how long that takes, at what time of day. Pure.
//
//   event   == { at, site, kind, ... }: when, on which watched site, and what
//   arrive  == a watched page came in front of you: its kind of page, the
//              watched site attention was last on (`from`), and the gap since
//              it left there (`gapMs`; 0 straight from one to the next)
//   rung    == a veil, pause or whisper drawn: by which signal and value, and
//              whether it was owed
//   answer  == a veil or pause answered: how (a practice's name, `kept`,
//              `chosen`, or `dodged`, when it was left), and ms from drawn
//              to answered; `latched: true` on a breath that passed hands
//              free, and absent otherwise
//   rest    == attention was away from every watched site for a rest or
//              longer: from `since` until `at`, when it came back. Logged as
//              it ends; while nothing is watched the worker sleeps, so a
//              rest is only known looking back
//   focus   == a stretch of attention on a site ended, `ms` long. One per
//              stretch, its start being the arrive before it: no chattier
//              than arrivals, and it carries how long you stayed
//   scroll  == screen-heights scrolled on a feed, over `ms` with attention:
//              a minute, or less when the minute was cut short
//
// No titles, addresses, video ids or search terms: a site and a kind of page
// are all that crosses the inbound gate (sighting.js), and all this sees.
//
//   ActivityDay == one day's events, at most DAY_MAX, and how many more were dropped

import { REST_MINUTES, GLANCE_SECONDS } from './vocabulary.js';
import { spanOf } from './state.js';

/** @typedef {import('./state.js').CoreState} CoreState */
/** @typedef {import('./vocabulary.js').Rung} Rung */
/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./vocabulary.js').Practice} Practice */
/** @typedef {import('./sighting.js').PageKind} PageKind */

/**
 * @typedef {{ at: number, site: string | null }} At
 * @typedef {At & { kind: 'arrive', page: PageKind, from: string | null, gapMs: number | null }} Arrive
 * @typedef {At & { kind: 'rung', rung: Rung, signal: Signal | null, value: number | null, owed: boolean }} RungEvent
 * @typedef {At & { kind: 'answer', rung: 'veil' | 'pause', how: Practice | 'kept' | 'chosen' | 'dodged', ms: number | null, latched?: true }} Answer
 * @typedef {At & { kind: 'rest', since: number }} Rest
 * @typedef {At & { kind: 'focus', ms: number }} Focus
 * @typedef {At & { kind: 'scroll', screens: number, ms: number }} Scroll
 * @typedef {Arrive | RungEvent | Answer | Rest | Focus | Scroll} ActivityEvent
 * @typedef {{ events: ActivityEvent[], dropped: number }} ActivityDay
 * @typedef {{ tabId: number | null, how: Practice | 'kept' | 'chosen', latched?: true }} AnswerTaken  an answer, and the tab it came from; latched: a breath passed hands free
 */

/**
 * The most events one day keeps. A heavy day (six hours on watched sites) is
 * about 1,200, near 120 KB; at this cap a day is at most about 200 KB, and 30
 * days at most about 6 MB, inside storage.local's 10 MB.
 */
export const DAY_MAX = 2000;

/** Screens are kept to one decimal: 0.1 of a screen is finer than any route needs. */
export const SCREENS_STEP = 0.1;

/**
 * What a change of the core state means as events.
 * @param {{
 *   before: CoreState,
 *   after: CoreState,
 *   shown: Array<{ site: string, rung: Rung, signal: Signal, value: number, owed: unknown }>,
 *   answer?: AnswerTaken | null,
 *   now: number,
 * }} change  shown: the rungs drawn; answer: the answer this change was, if any
 * @returns {ActivityEvent[]}
 */
export function eventsOf({ before, after, shown, answer = null, now }) {
  /** @type {ActivityEvent[]} */
  const out = [];
  const answered = answer ? answeredTab(before, answer) : null;

  // A stretch of attention ended: the tab lost attention or went, moved to
  // another site, or the computer slept with it in front (the span was cut).
  for (const [id, tab] of Object.entries(before.tabs)) {
    const next = after.tabs[id];
    if (tab.since == null) continue;
    if (next && next.since != null && next.site === tab.site && next.stretch === tab.stretch) continue;
    out.push({ at: now, site: tab.site, kind: 'focus', ms: Math.max(0, endOf(tab, now) - (tab.stretch ?? tab.since)) });
  }

  // A rung left: a dodge, once the leaving stands. Attention gone from it
  // stands when it ends without a glance back (back to it later, an answer
  // elsewhere, its tab gone), logged at when it was left; a rung in front of
  // you whose cover goes (its tab closed, a new document) is one at once. A
  // page changing in place under the cover is not: the rung is still there.
  for (const [id, tab] of Object.entries(before.tabs)) {
    const up = tab.up;
    if (!up || id === answered?.id) continue;
    const next = after.tabs[id];
    if (up.left) {
      if (next?.up?.left?.at === up.left.at) continue;
      const glance = next?.up && next.since != null && now - up.left.at < GLANCE_SECONDS * 1000;
      if (!glance) out.push({ at: up.left.at, site: tab.site, kind: 'answer', rung: up.rung, how: 'dodged', ms: Math.max(0, up.left.at - up.at) });
    } else if (up.seen && !answer && !next?.up) {
      out.push({ at: now, site: tab.site, kind: 'answer', rung: up.rung, how: 'dodged', ms: Math.max(0, now - up.at) });
    }
  }

  // The answer, and to which rung.
  if (answer) {
    const up = answered?.tab.up;
    const rung = up?.rung ?? before.owed?.rung;
    if (rung) out.push({ at: now, site: (up ? answered?.tab.site : before.owed?.site) ?? null, kind: 'answer', rung, how: answer.how, ms: up ? now - up.at : null, ...(answer.latched ? { latched: true } : {}) });
  }

  // A watched page came in front of you: attention arrived, a new page did in
  // a tab that had it, or attention came back after the computer slept.
  for (const [id, tab] of Object.entries(after.tabs)) {
    const prev = before.tabs[id];
    if (tab.since == null || (prev && prev.since != null && prev.key === tab.key && prev.stretch === tab.stretch)) continue;
    const last = lastAttention(before, prev?.since != null ? id : null, now);
    if (last && last.gapMs >= REST_MINUTES * 60_000) out.push({ at: now, site: null, kind: 'rest', since: last.at });
    out.push({ at: now, site: tab.site, kind: 'arrive', page: tab.kind, from: last?.site ?? null, gapMs: last?.gapMs ?? null });
  }

  for (const s of shown) {
    out.push({ at: now, site: s.site, kind: 'rung', rung: s.rung, signal: s.owed ? null : s.signal, value: s.owed ? null : s.value, owed: !!s.owed });
  }
  return out;
}

/**
 * Which tab an answer answered: the tab it came from, or, from the toolbar,
 * the tab in front of you, else the one whose rung was left last.
 * @param {CoreState} before
 * @param {AnswerTaken} answer
 * @returns {{ id: string, tab: import('./state.js').TabPlace } | null}
 */
function answeredTab(before, answer) {
  const entries = Object.entries(before.tabs);
  const pick = answer.tabId != null
    ? entries.find(([id]) => id === String(answer.tabId))
    : entries.find(([, t]) => t.since != null && t.up) ?? entries.filter(([, t]) => t.up?.left).sort(([, a], [, b]) => (b.up?.left?.at ?? 0) - (a.up?.left?.at ?? 0))[0];
  return pick ? { id: pick[0], tab: pick[1] } : null;
}

/**
 * Where a tab's attention, unaccounted since `since`, ended: now, or at the
 * cap if the computer slept (spanOf, as dwell and the tally count it).
 * @param {import('./state.js').TabPlace} tab
 * @param {number} now
 */
function endOf(tab, now) {
  return tab.since == null ? now : tab.since + spanOf(tab.since, now);
}

/**
 * Where attention was last, before this change: a watched tab that had it
 * (no gap, unless the computer slept), or else the site last seen and how
 * long ago.
 * @param {CoreState} before
 * @param {string | null} same  this tab, if it already had attention (a new page in it)
 * @param {number} now
 * @returns {{ site: string, at: number, gapMs: number } | null}
 */
function lastAttention(before, same, now) {
  // A tab that had attention had it until now, or until the cap if the computer slept.
  const attending = same ? before.tabs[same] : Object.values(before.tabs).find((t) => t.since != null);
  if (attending) {
    const at = endOf(attending, now);
    return { site: attending.site, at, gapMs: now - at };
  }
  let best = null;
  for (const [site, s] of Object.entries(before.signals)) {
    if (s.lastSeen > 0 && (!best || s.lastSeen > best.at)) best = { site, at: s.lastSeen };
  }
  return best ? { ...best, gapMs: Math.max(0, now - best.at) } : null;
}

/** A scroll report this soon after its tab changed page is about the page before. */
export const SCROLL_LATE_MS = 1500;

/**
 * Which kind of page a scroll report, arriving now, is about.
 * @param {import('./state.js').TabPlace} tab
 * @param {number} now
 */
export function scrolledOn(tab, now) {
  return tab.was && now - tab.was.until < SCROLL_LATE_MS ? tab.was.kind : tab.kind;
}

/**
 * A scroll report from a feed: screen-heights, to one decimal, and over how
 * long, to the second (at most a minute). Nothing for none, or for numbers
 * that aren't.
 * @param {string} site
 * @param {unknown} screens
 * @param {unknown} ms
 * @param {number} now
 * @returns {Scroll | null}
 */
export function scrollEvent(site, screens, ms, now) {
  if (typeof screens !== 'number' || !Number.isFinite(screens) || screens <= 0) return null;
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null;
  const rounded = Math.round(Math.min(screens, 10_000) / SCREENS_STEP) * SCREENS_STEP;
  const over = Math.min(60_000, Math.max(1000, Math.round(ms / 1000) * 1000));
  return rounded > 0 ? { at: now, site, kind: 'scroll', screens: Number(rounded.toFixed(1)), ms: over } : null;
}

/**
 * Add events to a day, keeping at most DAY_MAX; past that, only a count.
 * @param {ActivityDay | undefined} day
 * @param {ActivityEvent[]} events
 * @returns {ActivityDay}
 */
export function addToDay(day, events) {
  const kept = day?.events ?? [];
  const room = Math.max(0, DAY_MAX - kept.length);
  return { events: [...kept, ...events.slice(0, room)], dropped: (day?.dropped ?? 0) + Math.max(0, events.length - room) };
}

/**
 * Accept a stored day that may be partial or hand-edited.
 * @param {unknown} raw
 * @returns {ActivityDay}
 */
export function readDay(raw) {
  const r = /** @type {Record<string, any>} */ (raw && typeof raw === 'object' ? raw : {});
  const events = Array.isArray(r.events) ? r.events.filter((e) => e && typeof e === 'object' && typeof e.at === 'number' && typeof e.kind === 'string') : [];
  return { events, dropped: typeof r.dropped === 'number' && r.dropped > 0 ? r.dropped : 0 };
}

/**
 * The export: every event kept, oldest first, with the settings and the
 * daily history to read them against. Never the journal.
 * @param {{ activity: Record<string, ActivityDay>, settings: unknown, history: unknown, now: number }} parts
 */
export function activityExport({ activity, settings, history, now }) {
  const days = Object.keys(activity).sort();
  return {
    exported: new Date(now).toISOString(),
    settings,
    history,
    events: days.flatMap((day) => activity[day].events).sort((a, b) => a.at - b.at),
    dropped: Object.fromEntries(days.filter((day) => activity[day].dropped > 0).map((day) => [day, activity[day].dropped])),
  };
}
