// Step progress from tool-description tags and STEP lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marksIn, stripTag, tagOf } from '../monitor/transcript-progress.mjs';
import { parseTranscript } from '../monitor/transcript-parse.mjs';
import { split, textPart, toolPart, finalText, toolCall } from './helpers/fixture.mjs';

const bash = (id, description) => toolPart(id, 'Bash', { command: 'ls', description });
const states = (rows) => parseTranscript(rows).progress?.states.join(' ');

test('tags: valid ones parse and are stripped, impossible ones are ignored', () => {
  assert.deepEqual(tagOf('[2/5] Run tests'), { n: 2, total: 5 });
  assert.equal(stripTag('[2/5] Run tests'), 'Run tests');
  for (const bad of ['[6/5] x', '[0/5] x', 'x [1/2]', '[1/9999] x', undefined]) assert.equal(tagOf(bad), null);
});

test('marks: lists, ranges and markdown bullets', () => {
  assert.deepEqual(marksIn('- STEP 1-3,5/5 done: all green\nSTEPS 4/5 failed: no key').map((m) => [m.n, m.ok, m.text]),
    [[1, true, 'all green'], [2, true, 'all green'], [3, true, 'all green'], [5, true, 'all green'], [4, false, 'no key']]);
  assert.deepEqual(marksIn('STEP 7/5 done: x\nSTEP 1-999999999/2 done: x').map((m) => m.n), [1, 2]);
});

test('no signal means no progress, not 0%', () => {
  assert.equal(parseTranscript([toolCall('a', 'Bash', { command: 'ls', description: 'Look' }, 3)]).progress, null);
});

test('a tag finishes earlier steps and moves "doing"', () => {
  assert.equal(states(split('m', [bash('a', '[1/4] Look'), bash('b', '[3/4] Test')], 5)), 'done done doing todo');
});

test('going back to a step reopens it; a failed step stays failed', () => {
  assert.equal(states(split('m', [bash('a', '[3/3] Test'), bash('b', '[2/3] Fix')], 5)), 'done doing todo');
  assert.equal(states([...split('m', [textPart('STEP 1/3 failed: no key'), bash('a', '[3/3] Go')], 5)]), 'failed done doing');
});

test('after a mark the next open step is doing', () => {
  assert.equal(states(split('m', [textPart('STEP 1/3 done: ok'), bash('a', 'Look')], 5)), 'done doing todo');
});

test('a finished agent keeps unreported steps unticked', () => {
  assert.equal(states([...split('m', [bash('a', '[2/3] Test')], 5), finalText('Done.', 4)]), 'done todo todo');
  assert.equal(states([...split('m', [bash('a', '[2/3] Test')], 5), finalText('STEP 1-3/3 done: ok', 4)]), 'done done done');
});

test('actions carry their step (untagged tools inherit it) and a readable label', () => {
  const p = parseTranscript(split('m', [toolPart('r', 'Read', { file_path: 'a' }), bash('a', '[2/3] Run tests'), toolPart('q', 'Read', { file_path: 'b' })], 5));
  assert.deepEqual(p.actions.map((a) => [a.step, a.label]), [[null, ''], [2, 'Run tests'], [2, '']]);
  assert.equal(p.steps[1].text, 'Bash: Run tests');
});
