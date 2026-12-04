// Open in Obsidian: the journal practice, where the journal lives. Pure.
//
//   obsidian uri == obsidian://daily + vault, if one is set + the line, appended, if one was typed
//
// `daily` is core Obsidian's own action (Obsidian URI, obsidian.md/help/uri):
// it creates or opens today's daily note, with the Daily notes core plugin on,
// and takes the parameters of `new`, so `append` + `content` add the line to
// the end of that note. No vault means Obsidian's own choice: the one last open.
// Each value is encoded whole, so a space is %20 and a slash %2F, as Obsidian asks.

/** Is this an address handed to Obsidian, not a page a tab went to? @param {string} url */
export const toObsidian = (url) => url.startsWith('obsidian:');

/**
 * @param {{ vault?: string, line?: string }} input  vault: a vault's name or
 *   id, empty for the last one open; line: the journal line, as kept
 * @returns {string}
 */
export function obsidianUri({ vault = '', line = '' }) {
  /** @type {[string, string][]} */
  const params = [];
  if (vault.trim()) params.push(['vault', vault.trim()]);
  if (line.trim()) params.push(['append', 'true'], ['content', line.trim()]);
  const query = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `obsidian://daily${query ? `?${query}` : ''}`;
}
