// Where words come from, highest precedence first: options-page edits, then
// words.local.txt beside the manifest (yours, never committed), then the
// shipped placeholders. Missing sources are skipped quietly.

/** @typedef {import('../core/words.js').WordsSource} WordsSource */

/** @returns {Promise<Array<{ source: WordsSource, text: string | null }>>} */
export async function readWordsSources() {
  const [{ words: edits }, local, fallback] = await Promise.all([
    chrome.storage.local.get('words'),
    readPackaged('words.local.txt'),
    readPackaged('words.default.txt'),
  ]);
  return [
    { source: 'edits', text: typeof edits === 'string' ? edits : null },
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
