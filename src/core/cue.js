// The boundary between the shell and the page, named in one place.
//
//   cue     == rung + its words + signal line + the pause settings:
//              what the overlay shows. Background → page, message type 'cue'.
//   choice  == what the person chose on the overlay. Page → background as a
//              message when it changes state ('practice', 'chosen-window');
//              'keep-watching' and 'back' stay in the page.
//   attention: page → background, { type: 'attention', attending }.
//
// Pure: building a cue picks its words and advances the rotation.

import { pickLine } from './words.js';
import { signalLine } from './drift.js';

/** @typedef {import('./vocabulary.js').Rung} Rung */
/** @typedef {import('./vocabulary.js').Signal} Signal */
/** @typedef {import('./vocabulary.js').Practice} Practice */
/** @typedef {import('./vocabulary.js').Settings} Settings */
/** @typedef {import('./words.js').Words} Words */

/**
 * @typedef {{
 *   rung: Rung,
 *   phrase: string,
 *   signalLine: string,
 *   practices: { breath: string, posture: string[], walk: string, journal: string },
 *   holdSeconds: number,
 *   windowMinutes: number,
 *   topRung: Settings['topRung'],
 *   walkTab: Settings['walkTab'],
 * }} Cue
 */

/**
 * @typedef {{ type: 'practice', practice: Practice, line?: string }
 *   | { type: 'chosen-window', minutes?: number }
 *   | { type: 'keep-watching' }
 *   | { type: 'back' }} Choice
 */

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
  // A whisper is one line; a veil or pause carries what each practice will say.
  const practices = rung === 'whisper'
    ? { breath: '', posture: [], walk: '', journal: '' }
    : { breath: pick('breath'), posture: [...(words.posture ?? [])], walk: pick('walk'), journal: pick('journal') };
  return {
    cue: {
      rung,
      phrase: pick(rung),
      signalLine: signalLine(signal, value),
      practices,
      holdSeconds: settings.holdSeconds,
      windowMinutes: settings.windowMinutes,
      topRung: settings.topRung,
      walkTab: settings.walkTab,
    },
    rotation: next,
  };
}
