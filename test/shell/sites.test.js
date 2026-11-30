import { test } from 'node:test';
import assert from 'node:assert/strict';
import { originsFor } from '../../src/shell/sites.js';

test('one https origin pattern per name a site goes by, covering its subdomains', () => {
  assert.deepEqual(originsFor('youtube.com'), ['https://*.youtube.com/*']);
  assert.deepEqual(originsFor('x.com'), ['https://*.x.com/*', 'https://*.twitter.com/*'], 'its alias too');
});
