import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cueFor, PRACTICE_LABELS } from '../../src/core/cue.js';
import { normalizeSettings } from '../../src/core/settings.js';
import { PRACTICES } from '../../src/core/vocabulary.js';

const WORDS = {
  whisper: ['w1', 'w2'],
  veil: ['v1'],
  pause: ['p1', 'p2'],
  breath: ['b1'],
  posture: ['feet', 'crown'],
  walk: ['go'],
  journal: ['what?'],
  choose: ['now choose'],
  thanks: ['thanks'],
  leave: ['go', 'off you go'],
};
const settings = normalizeSettings({ holdSeconds: 20, topRung: 'invite', walkTab: 'closed' });

test('a whisper cue carries one line, no offers and no moments', () => {
  const { cue, rotation } = cueFor({ rung: 'whisper', signal: 'hops', value: 4, words: WORDS, rotation: {}, settings, random: () => 0 });
  assert.equal(cue.phrase, 'w1');
  assert.equal(cue.signalLine, '4 searches, nothing settled');
  assert.deepEqual(cue.offers, []);
  assert.deepEqual(cue.moments, { choose: '', thanks: '', leave: '' });
  assert.deepEqual(rotation, { whisper: 0 });
});

test('a veil cue offers every practice in order, the moments\' lines and the pause settings', () => {
  const { cue, rotation } = cueFor({ rung: 'veil', signal: 'chain', value: 6, words: WORDS, rotation: {}, settings, random: () => 0 });
  assert.deepEqual(cue.offers.map((o) => o.practice), PRACTICES);
  assert.deepEqual(cue.offers.map((o) => o.lines), [['b1'], ['feet', 'crown'], ['go'], ['what?']]);
  assert.deepEqual(cue.offers[0], { practice: 'breath', ...PRACTICE_LABELS.breath, lines: ['b1'] });
  assert.deepEqual(cue.moments, { choose: 'now choose', thanks: 'thanks', leave: 'go' });
  assert.deepEqual([cue.holdSeconds, cue.windowMinutes, cue.topRung, cue.walkTab], [20, 15, 'invite', 'closed']);
  assert.deepEqual(rotation, { breath: 0, walk: 0, journal: 0, choose: 0, thanks: 0, leave: 0, veil: 0 });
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
  assert.deepEqual(cue.offers[1].lines, []);
  assert.deepEqual(cue.offers[0].lines, ['']);
  assert.equal(cue.moments.choose, '');
});
