// The boundary between the shell and the page, named in one place.
//
//   cue       == rung + its words + signal line + the pause settings:
//                what the overlay shows. Background → page.
//   offer     == practice + its label and hint + its words: one practice
//                as the veil offers it. A cue carries them in order (offers).
//   choice    == what the person chose that changes state: a practice taken,
//                a chosen window, or Keep watching (one more in the run).
//                Page → background, sent as it is. A journal taken with
//                Open in Obsidian says so (openIn); the shell opens it.
//   dismissal == the person goes back to the page now: keep watching, or
//                back on purpose. It stays in the page, which resumes what
//                it paused. (A practice ends without one; the page stays paused.)
//   featured  == the practice the veil offers first, with its words; it
//                rotates by the words' rule, never the same twice running
//   attention == whether this tab is visible and focused. Page → background.
//   scroll    == screen-heights scrolled with attention, and over how long:
//                each minute, or at a page change or a look away. Page →
//                background, which keeps it only for a feed.
//   clear-history, clear-activity: options page → background, so the clear
//                joins the worker's queue of writes instead of racing it.
//
// Every message's type is a MESSAGE value. The page side (page.js,
// overlay.js) loads as classic scripts, which cannot import this module, so
// test/core/gate.test.js holds them to these names.
//
// Pure: building a cue picks its words and advances the rotation.

import { pickLine } from './words.js';
import { signalLine, owedLine } from './drift.js';
import { keepWaitSeconds } from './signals.js';
import { PRACTICES, MOMENTS } from './vocabulary.js';

/** @typedef {import('./vocabulary.js').Rung} Rung */
/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./vocabulary.js').Practice} Practice */
/** @typedef {import('./vocabulary.js').Moment} Moment */
/** @typedef {import('./vocabulary.js').Afterwards} Afterwards */
/** @typedef {import('./settings.js').Settings} Settings */
/** @typedef {import('./words.js').Words} Words */

/** The type of every message that crosses between the page and the shell. */
export const MESSAGE = Object.freeze({
  cue: 'cue',
  attention: 'attention',
  practice: 'practice',
  chosenWindow: 'chosen-window',
  keepWatching: 'keep-watching',
  clearHistory: 'clear-history',
  scroll: 'scroll',
  clearActivity: 'clear-activity',
});

/**
 * How the veil names each practice. Fixed text: the words a practice speaks
 * are yours; its label and hints are not. The hint is the one-line action
 * under the featured practice on the veil; walk's says what the tab does
 * meanwhile. The card hint is what the practice's own card says, once it is
 * taken; only the breath card shows one.
 * @type {Readonly<Record<Practice, { label: string, hint: string, cardHint: string }>>}
 */
export const PRACTICE_LABELS = Object.freeze({
  breath: { label: 'Breath hold', hint: 'press, then hold any key', cardHint: 'hold any key' },
  posture: { label: 'Posture', hint: 'do it here, then Done', cardHint: '' },
  walk: { label: 'Walk', hint: 'go; the tab will wait', cardHint: '' },
  journal: { label: 'Journal', hint: 'write one line', cardHint: '' },
});

/** Walk's hint, by what the tab does once you go. @type {Readonly<Record<Afterwards, string>>} */
const WALK_HINT = Object.freeze({
  back: 'go, then come back to the page',
  choose: 'go, then choose',
  veiled: 'go; the tab will wait',
  close: 'go; the tab will close',
});

/**
 * lines: the words it speaks. Posture lists every line; the others speak one.
 * @typedef {{ practice: Practice, label: string, hint: string, cardHint: string, lines: string[] }} Offer
 */

/**
 * @typedef {{
 *   rung: Rung,
 *   phrase: string,
 *   signalLine: string,
 *   offers: Offer[],
 *   moments: Record<Moment, string>,
 *   holdSeconds: number,
 *   windowMinutes: number,
 *   topRung: Settings['topRung'],
 *   afterwards: Settings['afterwards'],
 *   featured: Practice,
 *   kept: number,
 *   keepWaitSeconds: number,
 * }} Cue
 *
 * featured: the veil's first practice. kept: Keep watchings in this run;
 * keepWaitSeconds: how long Keep watching waits on this veil.
 */

/**
 * @typedef {{ type: 'practice', practice: Practice, line?: string, openIn?: 'obsidian', latched?: true }
 *   | { type: 'chosen-window', minutes?: number }
 *   | { type: 'keep-watching' }} Choice
 */

/** @typedef {'keep-watching' | 'on-purpose'} Dismissal */

/**
 * @typedef {{ type: 'cue', cue: Cue }
 *   | { type: 'attention', attending: boolean, fresh?: boolean }
 *   | { type: 'scroll', screens: number, ms: number }
 *   | Choice} Message
 */

/** The rotation's key for the featured practice, beside the words groups'. */
const FEATURED = 'featured practice';

/**
 * @param {{
 *   rung: Rung, signal: Signal | null, value: number | null, kept?: number,
 *   owed?: { rung: 'veil' | 'pause', site: string } | null,
 *   words: Words, rotation: Record<string, number>, settings: Settings,
 *   random?: () => number,
 * }} input  kept: the site's Keep watchings in this run; owed: the rung left
 *   unanswered that this one steps up from, which its quiet line names
 * @returns {{ cue: Cue, rotation: Record<string, number> }}
 */
export function cueFor({ rung, signal, value, kept = 0, owed = null, words, rotation, settings, random }) {
  const next = { ...rotation };
  const pick = (group) => {
    const p = pickLine(words[group], next[group], random);
    next[group] = p.index;
    return p.line;
  };
  // A whisper is one line; a veil or pause carries what each practice and
  // each moment after it will say.
  const whisper = rung === 'whisper';
  const offers = whisper ? [] : PRACTICES.map((practice) => ({
    practice,
    ...PRACTICE_LABELS[practice],
    ...(practice === 'walk' ? { hint: WALK_HINT[settings.afterwards.walk] } : {}),
    lines: practice === 'posture' ? [...(words.posture ?? [])] : [pick(practice)],
  }));
  // The featured practice rotates only when a veil offers it, by the words' rule.
  let featured = /** @type {Practice} */ (PRACTICES[next[FEATURED] ?? 0] ?? PRACTICES[0]);
  if (rung === 'veil') {
    const f = pickLine(PRACTICES, next[FEATURED], random);
    next[FEATURED] = f.index;
    featured = /** @type {Practice} */ (f.line);
  }
  const moments = /** @type {Record<Moment, string>} */ (
    Object.fromEntries(MOMENTS.map((m) => [m, whisper ? '' : pick(m)]))
  );
  return {
    cue: {
      rung,
      phrase: pick(rung),
      signalLine: owed ? owedLine(owed) : signal ? signalLine(signal, value ?? 0) : '',
      offers,
      moments,
      holdSeconds: settings.holdSeconds,
      windowMinutes: settings.windowMinutes,
      topRung: settings.topRung,
      afterwards: { ...settings.afterwards },
      featured,
      kept,
      keepWaitSeconds: keepWaitSeconds(kept),
    },
    rotation: next,
  };
}
