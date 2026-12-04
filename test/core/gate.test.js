// The outbound gate (src/core/cue.js) names every message type. The page
// side loads as classic scripts, which can't import it, so this holds the
// names they use to MESSAGE, and keeps the names out of everywhere else.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MESSAGE } from '../../src/core/cue.js';

const ROOT = new URL('../../', import.meta.url).pathname;
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const NAMES = Object.values(MESSAGE);
const CLASSIC = ['src/shell/page.js', 'src/overlay/overlay.js'];

/** Every `type: '…'` and `type === '…'` in a file. */
const typesIn = (text) => [...text.matchAll(/type(?::|\s*===)\s*'([^']+)'/g)].map((m) => m[1]);

function sources(dir) {
  return readdirSync(join(ROOT, dir), { recursive: true })
    .filter((f) => String(f).endsWith('.js'))
    .map((f) => join(dir, String(f)));
}

test('the page side speaks only the gate\'s message names', () => {
  for (const file of CLASSIC) {
    const used = typesIn(read(file));
    assert.ok(used.length > 0, `${file} sends or reads messages`);
    for (const t of used) assert.ok(NAMES.includes(t), `${file}: '${t}' is not a MESSAGE name`);
  }
  // Between them they cover every message the page trades: what one side sends, the other reads.
  const pageSide = [MESSAGE.cue, MESSAGE.attention, MESSAGE.practice, MESSAGE.chosenWindow, MESSAGE.keepWatching, MESSAGE.scroll];
  assert.deepEqual([...new Set(CLASSIC.flatMap((f) => typesIn(read(f))))].sort(), [...pageSide].sort());
});

test('modules that can import the gate never spell a message name out', () => {
  for (const file of sources('src').filter((f) => !CLASSIC.includes(f) && f !== 'src/core/cue.js')) {
    assert.deepEqual(typesIn(read(file)).filter((t) => NAMES.includes(t)), [], `${file} spells a message type; use MESSAGE`);
    for (const name of NAMES) assert.ok(!read(file).includes(`case '${name}'`), `${file} routes on '${name}' by hand`);
  }
});

test('the overlay offers the cue\'s practices instead of keeping its own list', () => {
  const overlay = read('src/overlay/overlay.js');
  assert.match(overlay, /for \(const offer of cue\.offers\)/);
  assert.ok(!/'Breath hold'|'one long hold'/.test(overlay), 'practice labels live in cue.js');
});
