import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cueFor } from '../../src/core/cue.js';
import { normalizeSettings } from '../../src/core/vocabulary.js';

const WORDS = {
  whisper: ['w1', 'w2'],
  veil: ['v1'],
  pause: ['p1', 'p2'],
  breath: ['b1'],
  posture: ['feet', 'crown'],
  walk: ['go'],
  journal: ['what?'],
};
const settings = normalizeSettings({ holdSeconds: 20, topRung: 'invite', walkTab: 'closed' });

test('a whisper cue carries one line and no practices', () => {
  const { cue, rotation } = cueFor({ rung: 'whisper', signal: 'hops', value: 4, words: WORDS, rotation: {}, settings, random: () => 0 });
  assert.equal(cue.phrase, 'w1');
  assert.equal(cue.signalLine, '4 searches, nothing settled');
  assert.deepEqual(cue.practices, { breath: '', posture: [], walk: '', journal: '' });
  assert.deepEqual(rotation, { whisper: 0 });
});

test('a veil cue carries every practice and the pause settings', () => {
  const { cue, rotation } = cueFor({ rung: 'veil', signal: 'chain', value: 6, words: WORDS, rotation: {}, settings, random: () => 0 });
  assert.deepEqual(cue.practices, { breath: 'b1', posture: ['feet', 'crown'], walk: 'go', journal: 'what?' });
  assert.deepEqual([cue.holdSeconds, cue.windowMinutes, cue.topRung, cue.walkTab], [20, 15, 'invite', 'closed']);
  assert.deepEqual(rotation, { breath: 0, walk: 0, journal: 0, veil: 0 });
});

test('the rotation carries across cues, so a line never repeats twice running', () => {
  let rotation = {};
  let last = '';
  for (let i = 0; i < 20; i++) {
    const r = cueFor({ rung: 'pause', signal: 'dwell', value: 40, words: WORDS, rotation, settings });
    assert.notEqual(r.cue.phrase, last);
    last = r.cue.phrase;
    rotation = r.rotation;
  }
});

test('missing words give empty lines, not a crash', () => {
  const { cue } = cueFor({ rung: 'veil', signal: 'chain', value: 6, words: {}, rotation: {}, settings });
  assert.equal(cue.phrase, '');
  assert.deepEqual(cue.practices.posture, []);
});
