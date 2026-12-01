import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readHead, commitOf, reloadDue } from '../../src/core/stamp.js';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);

test('HEAD names a ref, or a commit when detached; anything else is no stamp', () => {
  assert.deepEqual(readHead('ref: refs/heads/main\n'), { ref: 'refs/heads/main' });
  assert.deepEqual(readHead(`${A}\n`), { commit: A });
  assert.deepEqual(readHead('c'.repeat(64)), { commit: 'c'.repeat(64) }, 'sha-256 repositories too');
  assert.equal(readHead(''), null);
  assert.equal(readHead('gitdir: /elsewhere/.git/worktrees/x'), null, 'a worktree\'s .git file is not HEAD');
  assert.equal(readHead('ref: ../../etc/passwd'), null);
});

test('a ref\'s commit comes from its own file, else from packed-refs', () => {
  assert.equal(commitOf('refs/heads/main', `${A}\n`, null), A);
  const packed = `# pack-refs with: peeled fully-peeled sorted\n${B} refs/heads/main\n${A} refs/remotes/origin/main\n`;
  assert.equal(commitOf('refs/heads/main', null, packed), B);
  assert.equal(commitOf('refs/heads/main', `${A}\n`, packed), A, 'a loose ref is newer than the packed one');
  assert.equal(commitOf('refs/heads/other', null, packed), null);
  assert.equal(commitOf('refs/heads/main', null, null), null);
});

test('reload only when the stamp now is known and has moved on from the one at load', () => {
  assert.equal(reloadDue(A, B), true);
  assert.equal(reloadDue(A, A), false);
  assert.equal(reloadDue(A, null), false, 'a failed read, or a rebase part way, never reloads');
  assert.equal(reloadDue(null, null), false, 'no git checkout: never');
  assert.equal(reloadDue(null, B), true, 'no stamp at load, one now: reload once, and the next load notes it');
});
