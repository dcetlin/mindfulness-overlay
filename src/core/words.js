// Words: the phrases each rung, practice and moment speaks. Pure.
//
// Format: a plain-text file of groups. A line starting with "#" names a
// group; every non-blank line after it, up to the next "#", is one phrase.
// Lines before the first "#" are a preamble and are ignored.
//
//   # whisper
//   Still choosing this?
//
// Precedence, group by group: options-page edits, then words.local.txt, then
// words.default.txt. Each group comes from the first source that has lines
// for it, so a local file can hold only the groups you have written so far.

import { RUNGS, PRACTICES, MOMENTS } from './vocabulary.js';

/** @typedef {Record<string, string[]>} Words */
/** @typedef {'edits' | 'local' | 'default'} WordsSource */

/** The groups the overlay speaks from, in the order a file lists them. */
export const GROUPS = Object.freeze([...RUNGS, ...PRACTICES, ...MOMENTS]);

/**
 * @param {string | null | undefined} text
 * @returns {Words}
 */
export function parseWords(text) {
  /** @type {Words} */
  const out = {};
  /** @type {string | null} */
  let group = null;
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      group = line.replace(/^#+/, '').trim().toLowerCase();
      out[group] ??= [];
      continue;
    }
    if (group) out[group].push(line);
  }
  return out;
}

/**
 * Merge sources in precedence order.
 * @param {Array<{ source: WordsSource, text: string | null | undefined }>} sources  highest first
 * @returns {{ words: Words, from: Record<string, WordsSource> }}
 */
export function mergeWords(sources) {
  /** @type {Words} */
  const words = {};
  /** @type {Record<string, WordsSource>} */
  const from = {};
  for (const { source, text } of sources) {
    for (const [group, lines] of Object.entries(parseWords(text))) {
      if (lines.length && !words[group]) {
        words[group] = lines;
        from[group] = source;
      }
    }
  }
  return { words, from };
}

/**
 * Write words back out in the file format, known groups first.
 * @param {Words} words
 * @returns {string}
 */
export function formatWords(words) {
  const order = [...GROUPS, ...Object.keys(words).filter((g) => !GROUPS.includes(/** @type {any} */ (g)))];
  return order
    .filter((g) => words[g]?.length)
    .map((g) => `# ${g}\n${words[g].join('\n')}`)
    .join('\n\n') + '\n';
}

/**
 * Pick a line from a group, never the same line twice running.
 * @param {readonly string[] | undefined} lines
 * @param {number | undefined} lastIndex  the index picked last time, if any
 * @param {() => number} [random]  returns [0, 1); injectable for tests
 * @returns {{ line: string, index: number }}
 */
export function pickLine(lines, lastIndex, random = Math.random) {
  if (!lines || lines.length === 0) return { line: '', index: -1 };
  let index = Math.floor(random() * lines.length) % lines.length;
  if (lines.length > 1 && index === lastIndex) index = (index + 1) % lines.length;
  return { line: lines[index], index };
}
