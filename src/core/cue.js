// The boundary between the shell and the page, named in one place.
//
//   cue       == rung + its words + signal line + the pause settings:
//                what the overlay shows. Background → page.
//   offer     == practice + its label and hint + its words: one practice
//                as the veil offers it. A cue carries them in order (offers).
//   choice    == what the person chose that changes state: a practice taken,
//                or a chosen window. Page → background, sent as it is.
//   dismissal == the person goes back to the page now: keep watching, or
//                back on purpose. It stays in the page, which resumes what
//                it paused. (A practice ends without one; the page stays paused.)
//   attention == whether this tab is visible and focused. Page → background.
//   clear-history: options page → background, so the clear joins the
//                worker's queue of writes instead of racing it.
//
// Every message's type is a MESSAGE value. The page side (page.js,
// overlay.js) loads as classic scripts, which cannot import this module, so
// test/core/gate.test.js holds them to these names.
//
// Pure: building a cue picks its words and advances the rotation.

import { pickLine } from './words.js';
import { signalLine } from './drift.js';
import { PRACTICES, MOMENTS } from './vocabulary.js';

/** @typedef {import('./vocabulary.js').Rung} Rung */
/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./vocabulary.js').Practice} Practice */
/** @typedef {import('./vocabulary.js').Moment} Moment */
/** @typedef {import('./settings.js').Settings} Settings */
/** @typedef {import('./words.js').Words} Words */

/** The type of every message that crosses between the page and the shell. */
export const MESSAGE = Object.freeze({
  cue: 'cue',
  attention: 'attention',
  practice: 'practice',
  chosenWindow: 'chosen-window',
  clearHistory: 'clear-history',
});

/**
 * How the veil names each practice. Fixed text: the words a practice speaks
 * are yours; its label and hint are not.
 * @type {Readonly<Record<Practice, { label: string, hint: string }>>}
 */
export const PRACTICE_LABELS = Object.freeze({
  breath: { label: 'Breath hold', hint: 'one long hold' },
  posture: { label: 'Posture', hint: 'reset the body' },
  walk: { label: 'Walk', hint: 'leave the screen' },
  journal: { label: 'Journal', hint: 'one line' },
});

/**
 * lines: the words it speaks. Posture lists every line; the others speak one.
 * @typedef {{ practice: Practice, label: string, hint: string, lines: string[] }} Offer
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
 *   walkTab: Settings['walkTab'],
 * }} Cue
 */

/**
 * @typedef {{ type: 'practice', practice: Practice, line?: string }
 *   | { type: 'chosen-window', minutes?: number }} Choice
 */

/** @typedef {'keep-watching' | 'on-purpose'} Dismissal */

/**
 * @typedef {{ type: 'cue', cue: Cue }
 *   | { type: 'attention', attending: boolean }
 *   | Choice} Message
 */

/**
 * @param {{
 *   rung: Rung, signal: Signal, value: number,
 *   words: Words, rotation: Record<string, number>, settings: Settings,
 *   random?: () => number,
 * }} input
 * @returns {{ cue: Cue, rotation: Record<string, number> }}
 */
export function cueFor({ rung, signal, value, words, rotation, settings, random }) {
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
    lines: practice === 'posture' ? [...(words.posture ?? [])] : [pick(practice)],
  }));
  const moments = /** @type {Record<Moment, string>} */ (
    Object.fromEntries(MOMENTS.map((m) => [m, whisper ? '' : pick(m)]))
  );
  return {
    cue: {
      rung,
      phrase: pick(rung),
      signalLine: signalLine(signal, value),
      offers,
      moments,
      holdSeconds: settings.holdSeconds,
      windowMinutes: settings.windowMinutes,
      topRung: settings.topRung,
      walkTab: settings.walkTab,
    },
    rotation: next,
  };
}
