// Where words come from, highest precedence first: options-page edits, then
// words.local.txt beside the manifest (yours, never committed), then the
// shipped default words. Missing sources are skipped quietly.

import { loadWordsEdits } from './store.js';

/** @typedef {import('../core/words.js').WordsSource} WordsSource */

/** @returns {Promise<Array<{ source: WordsSource, text: string | null }>>} */
export async function readWordsSources() {
  const [edits, local, fallback] = await Promise.all([
    loadWordsEdits(),
    readPackaged('words.local.txt'),
    readPackaged('words.default.txt'),
  ]);
  return [
    { source: 'edits', text: edits },
    { source: 'local', text: local },
    { source: 'default', text: fallback },
  ];
}

/** @param {string} path @returns {Promise<string | null>} */
async function readPackaged(path) {
  try {
    const res = await fetch(chrome.runtime.getURL(path));
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}
