import { test } from 'node:test';
import assert from 'node:assert/strict';
import { originFor } from '../../src/shell/sites.js';

test('one https origin pattern per site, covering its subdomains', () => {
  assert.equal(originFor('youtube.com'), 'https://*.youtube.com/*');
});
