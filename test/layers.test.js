// The folder level tells one story: each folder names what its code may touch.
//
//   src/core     pure: no browser, no DOM
//   src/overlay  the DOM only: no extension calls
//   src/shell    chrome.*, and of it only store.js touches chrome.storage

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../', import.meta.url).pathname;
const files = (dir) => readdirSync(join(ROOT, dir), { recursive: true })
  .filter((f) => String(f).endsWith('.js'))
  .map((f) => join(dir, String(f)));
const code = (file) => readFileSync(join(ROOT, file), 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');

test('the core never reaches the browser or the DOM', () => {
  for (const f of files('src/core')) assert.ok(!/\b(chrome|document|window)\./.test(code(f)), f);
});

test('the overlay never makes an extension call', () => {
  for (const f of files('src/overlay')) assert.ok(!/\bchrome\./.test(code(f)), f);
});

test('only store.js reaches chrome.storage', () => {
  for (const f of files('src/shell')) {
    if (f === 'src/shell/store.js') continue;
    assert.ok(!/chrome\.storage\.(local|session|onChanged)/.test(code(f)), f);
  }
});
