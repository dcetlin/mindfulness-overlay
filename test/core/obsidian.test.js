// Open in Obsidian's address: core Obsidian's daily note, the vault only when
// one is set, the line only when one was typed, every value encoded whole.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { obsidianUri, toObsidian } from '../../src/core/obsidian.js';

test('no vault, no line: today\'s daily note in the vault last open', () => {
  assert.equal(obsidianUri({}), 'obsidian://daily');
  assert.equal(obsidianUri({ vault: '', line: '' }), 'obsidian://daily');
  assert.equal(obsidianUri({ vault: '   ', line: ' \n ' }), 'obsidian://daily', 'blank is none');
});

test('a vault, no line: that vault\'s daily note', () => {
  assert.equal(obsidianUri({ vault: 'Sample Vault' }), 'obsidian://daily?vault=Sample%20Vault');
});

test('a line, no vault: appended to the daily note', () => {
  assert.equal(obsidianUri({ line: 'Looking for rest' }), 'obsidian://daily?append=true&content=Looking%20for%20rest');
});

test('a vault and a line: both, vault first', () => {
  assert.equal(
    obsidianUri({ vault: 'Sample Vault', line: 'one line' }),
    'obsidian://daily?vault=Sample%20Vault&append=true&content=one%20line',
  );
});

test('every value is encoded whole: spaces as %20, slashes as %2F, nothing can break out', () => {
  const uri = obsidianUri({ vault: 'a/b & c', line: 'x=1&vault=other #tag? 50% +ok\nnext' });
  assert.equal(uri, 'obsidian://daily?vault=a%2Fb%20%26%20c&append=true&content=x%3D1%26vault%3Dother%20%23tag%3F%2050%25%20%2Bok%0Anext');
  const params = new URL(uri).searchParams;
  assert.deepEqual([...params.keys()], ['vault', 'append', 'content'], 'no smuggled parameter');
  assert.equal(params.get('vault'), 'a/b & c');
  assert.equal(params.get('content'), 'x=1&vault=other #tag? 50% +ok\nnext');
});

test('words beyond ASCII travel as UTF-8', () => {
  assert.equal(obsidianUri({ line: 'café ✨' }), 'obsidian://daily?append=true&content=caf%C3%A9%20%E2%9C%A8');
});

test('an address handed to Obsidian is not a page; web pages are', () => {
  assert.equal(toObsidian('obsidian://daily?append=true&content=x'), true);
  assert.equal(toObsidian('https://x.com/home'), false);
  assert.equal(toObsidian('https://x.com/?q=obsidian://daily'), false);
});
