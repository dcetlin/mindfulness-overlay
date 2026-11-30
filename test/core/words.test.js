import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseWords, mergeWords, formatWords, pickLine, GROUPS } from '../../src/core/words.js';

test('parse: groups under # headings, preamble and blank lines ignored', () => {
  const text = 'A note before any heading.\n\n# Whisper\nStill choosing this?\n\n  Shoulders.  \n#veil\nPause.\r\n';
  assert.deepEqual(parseWords(text), { whisper: ['Still choosing this?', 'Shoulders.'], veil: ['Pause.'] });
  assert.deepEqual(parseWords(''), {});
  assert.deepEqual(parseWords(null), {});
});

test('the shipped defaults cover every group the overlay speaks from', () => {
  const words = parseWords(readFileSync(new URL('../../words.default.txt', import.meta.url), 'utf8'));
  for (const g of GROUPS) assert.ok(words[g]?.length, `words.default.txt has lines for ${g}`);
});

test('precedence: edits, then local file, then defaults, group by group', () => {
  const { words, from } = mergeWords([
    { source: 'edits', text: '# whisper\nmine, edited' },
    { source: 'local', text: '# whisper\nmine, from file\n# veil\nveil from file\n# pause\n' },
    { source: 'default', text: '# whisper\nplaceholder\n# veil\nplaceholder veil\n# pause\nplaceholder pause' },
  ]);
  assert.deepEqual(words, { whisper: ['mine, edited'], veil: ['veil from file'], pause: ['placeholder pause'] });
  assert.deepEqual(from, { whisper: 'edits', veil: 'local', pause: 'default' });
});

test('precedence: a missing local file falls through quietly', () => {
  const { from } = mergeWords([
    { source: 'edits', text: null },
    { source: 'local', text: null },
    { source: 'default', text: '# whisper\nplaceholder' },
  ]);
  assert.deepEqual(from, { whisper: 'default' });
});

test('format round-trips through parse', () => {
  const words = { veil: ['b'], whisper: ['a', 'a2'], extra: ['z'] };
  const text = formatWords(words);
  assert.equal(text, '# whisper\na\na2\n\n# veil\nb\n\n# extra\nz\n');
  assert.deepEqual(parseWords(text), { whisper: ['a', 'a2'], veil: ['b'], extra: ['z'] });
});

test('pick never repeats a line twice running', () => {
  const lines = ['one', 'two', 'three'];
  // A random source that always lands on index 1 would repeat; pick steps past it.
  const stuck = () => 0.4;
  const first = pickLine(lines, undefined, stuck);
  assert.equal(first.index, 1);
  const second = pickLine(lines, first.index, stuck);
  assert.notEqual(second.index, first.index);
  // Over many real draws, no two in a row match.
  let last;
  for (let i = 0; i < 500; i++) {
    const p = pickLine(lines, last);
    assert.notEqual(p.index, last);
    last = p.index;
  }
});

test('pick handles one line and no lines', () => {
  assert.deepEqual(pickLine(['only'], 0), { line: 'only', index: 0 });
  assert.deepEqual(pickLine([], undefined), { line: '', index: -1 });
  assert.deepEqual(pickLine(undefined, undefined), { line: '', index: -1 });
});
