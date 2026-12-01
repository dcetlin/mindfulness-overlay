// The stamp: which commit the unpacked folder is checked out at. A pull that
// changes any file moves it, so one small read stands for every file.
//
//   stamp  == HEAD, resolved to its commit
//   loaded == the stamp read when this copy of the code was loaded
//
// When the folder's stamp is known and no longer the loaded one, the code on
// disk is newer than the code running, and the extension reloads itself. No
// stamp now (no git checkout, a read that failed, or a rebase stopped part
// way, its files not yet settled) never reloads anything. No stamp at load
// reloads once a stamp can be read, so a failed read at load is not the end
// of keeping current.
//
// Pure: the shell reads the files; this reads their text.

const COMMIT = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/**
 * Files under .git that exist only while a rebase is stopped part way. HEAD
 * moves at each step of a rebase, before the folder is whole.
 */
export const UNSETTLED = Object.freeze(['rebase-merge/head-name', 'rebase-apply/next']);

/**
 * What .git/HEAD points at: a commit (detached), or a ref to look up.
 * @param {string} head  the text of .git/HEAD
 * @returns {{ commit: string } | { ref: string } | null}
 */
export function readHead(head) {
  const text = head.trim();
  if (COMMIT.test(text)) return { commit: text };
  const m = /^ref: (refs\/\S+)$/.exec(text);
  return m ? { ref: m[1] } : null;
}

/**
 * A ref's commit, from the text of its loose file or of .git/packed-refs.
 * @param {string} ref  e.g. refs/heads/main
 * @param {string | null} loose  the ref's own file, or null if it has none
 * @param {string | null} packed  .git/packed-refs, or null if there is none
 * @returns {string | null}
 */
export function commitOf(ref, loose, packed) {
  const own = loose?.trim() ?? '';
  if (COMMIT.test(own)) return own;
  for (const line of (packed ?? '').split('\n')) {
    const [commit, name] = line.trim().split(' ');
    if (name === ref && COMMIT.test(commit)) return commit;
  }
  return null;
}

/**
 * Reload when the folder's stamp is known and has moved on from the code
 * that is running.
 * @param {string | null} loaded  null: none could be read at load
 * @param {string | null} now  the folder's stamp now
 */
export function reloadDue(loaded, now) {
  return !!now && loaded !== now;
}
