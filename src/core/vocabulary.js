// The words everything else is built from. Pure: no browser calls.
//
//   drift   attention gone from chosen to pulled: the strongest signal over its limit
//   signal  a broad rhythm per watched site: chain, dwell, returns, hops
//   limit   where a signal starts to count as drift
//   rung    the overlay's answer to drift: whisper, veil, pause
//   practice  what the body can do instead: breath, posture, walk, journal
//   moment  a turn in the overlay that speaks a line: choose, thanks, leave
//   words   the phrases each rung, practice and moment speaks, grouped by name
//   rest    minutes away from a site, after which its run starts over
//   chosen window  minutes declared on purpose; signals stay quiet
//   afterwards  what the page does once a practice is done: back, choose, veiled, close
//   kept    Keep watchings in this run, per site; each makes the next one dearer
//
// What a person can tune lives in settings.js.

/** @typedef {'chain' | 'dwell' | 'returns' | 'hops'} Signal */
/** @typedef {'whisper' | 'veil' | 'pause'} Rung */
/** @typedef {'breath' | 'posture' | 'walk' | 'journal'} Practice */
/** @typedef {'choose' | 'thanks' | 'leave'} Moment */
/** @typedef {'back' | 'choose' | 'veiled' | 'close'} Afterwards */

/** @type {readonly Signal[]} */
export const SIGNALS = Object.freeze(['chain', 'dwell', 'returns', 'hops']);

/** @type {readonly Rung[]} */
export const RUNGS = Object.freeze(['whisper', 'veil', 'pause']);

/** @type {readonly Practice[]} */
export const PRACTICES = Object.freeze(['breath', 'posture', 'walk', 'journal']);

/**
 * choose == after the held breath, before the choice
 * thanks == after a practice is done
 * leave  == walking, or stepping away after a pause
 * @type {readonly Moment[]}
 */
export const MOMENTS = Object.freeze(['choose', 'thanks', 'leave']);

/**
 * What the page does once a practice is done. Every practice starts the
 * signals over, whatever comes after.
 *   back    a thank-you, then the page
 *   choose  Step away, or Back on purpose (quiet for the chosen window)
 *   veiled  the page waits under the cover until "I'm back"
 *   close   the tab closes
 * @type {readonly Afterwards[]}
 */
export const AFTERWARDS = Object.freeze(['back', 'choose', 'veiled', 'close']);

/**
 * Keep watching waits this many seconds, times one more than the Keep
 * watchings already in this run: 4, 8, 12… A rest or a practice resets it.
 */
export const KEEP_WAIT_SECONDS = 4;

/** Drift at which each rung arrives: at the limit, half again past it, double. */
export const RUNG_AT = Object.freeze({ whisper: 1, veil: 1.5, pause: 2 });

/** rest == minutes away from a watched site after which its chain, dwell and hops start over. */
export const REST_MINUTES = 10;

/**
 * glance == attention away from a veil or pause and back to the same tab
 * within this many seconds (the address bar, a notification, a look at
 * another window). It leaves nothing: the rung is still there, unanswered.
 */
export const GLANCE_SECONDS = 10;

/** recur == minutes before a rung asks again while drift holds at that rung. */
export const RECUR_MINUTES = 5;

/** A return is an arrival after at least this many minutes away from the site. */
export const RETURN_GAP_MINUTES = 2;

/** Returns are counted over a rolling span of this many minutes: an hour. */
export const RETURNS_SPAN_MINUTES = 60;

/**
 * The most one span of attention counts, in minutes. The shell accounts
 * attention every minute (its dwell alarm), so a longer span means the
 * computer slept with the tab in front of it, and sleep is not attention.
 */
export const MAX_SPAN_MINUTES = 3;
