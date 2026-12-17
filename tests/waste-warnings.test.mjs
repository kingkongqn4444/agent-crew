// Waste detection: the habits that inflate context re-reads (agent-monitor-waste.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, scanToolResults, wasteWarnings } from '../monitor/agent-monitor-waste.mjs';

const freshAcc = () => ({ bigResults: 0, worstLen: 0, worstTool: '', bigImages: 0 });
const clean = { peakContext: 40_000, toolCalls: 20, lastText: 'done', acc: freshAcc() };
const big = 'x'.repeat(LIMITS.resultChars + 1);
const img = (chars) => ({ type: 'image', source: { data: 'A'.repeat(chars) } });

test('limits match the crew rules (100K handoff, 60 steps)', () => {
  assert.equal(LIMITS.context, 100_000);
  assert.equal(LIMITS.steps, 60);
});

test('a clean agent gets no warnings', () => {
  assert.deepEqual(wasteWarnings(clean), []);
});

test('context over 100K without a handoff is flagged with its size in K', () => {
  const [w] = wasteWarnings({ ...clean, peakContext: 118_400 });
  assert.equal(w.k, 'ctx');
  assert.equal(w.n, 118);
  assert.match(w.t, /118K > 100K/);
});

test('context over 100K is fine when the agent wrote a handoff (English or Vietnamese)', () => {
  assert.deepEqual(wasteWarnings({ ...clean, peakContext: 150_000, lastText: 'Handoff: next agent continues at phase 3' }), []);
  assert.deepEqual(wasteWarnings({ ...clean, peakContext: 150_000, lastText: 'Bàn giao cho agent sau' }), []);
});

test('more than 60 steps is flagged; exactly 60 is not', () => {
  assert.deepEqual(wasteWarnings({ ...clean, toolCalls: 60 }), []);
  const [w] = wasteWarnings({ ...clean, toolCalls: 75 });
  assert.deepEqual({ k: w.k, n: w.n, max: w.max }, { k: 'steps', n: 75, max: 60 });
});

test('scanToolResults counts oversized results and remembers the worst tool', () => {
  const acc = freshAcc(), names = new Map([['t1', 'Bash'], ['t2', 'Read']]);
  scanToolResults([{ type: 'tool_result', tool_use_id: 't1', content: big }], names, acc);
  scanToolResults([{ type: 'tool_result', tool_use_id: 't2', content: [{ type: 'text', text: big + big }] }], names, acc);
  scanToolResults([{ type: 'tool_result', tool_use_id: 't1', content: 'small' }], names, acc);
  assert.equal(acc.bigResults, 2);
  assert.equal(acc.worstTool, 'Read');
  assert.equal(acc.worstLen, big.length * 2);
});

test('3+ oversized results are a habit; fewer are not', () => {
  assert.deepEqual(wasteWarnings({ ...clean, acc: { ...freshAcc(), bigResults: 2, worstLen: 20_000, worstTool: 'Bash' } }), []);
  const [w] = wasteWarnings({ ...clean, acc: { ...freshAcc(), bigResults: 3, worstLen: 20_400, worstTool: 'Bash' } });
  assert.deepEqual({ k: w.k, n: w.n, len: w.len, tool: w.tool }, { k: 'output', n: 3, len: 20, tool: 'Bash' });
});

test('full-size images are counted inside tool results and as loose parts; previews are not', () => {
  const acc = freshAcc();
  scanToolResults([{ type: 'tool_result', tool_use_id: 'x', content: [img(LIMITS.imageChars + 1)] }, img(LIMITS.imageChars + 1), img(5_000)], new Map(), acc);
  assert.equal(acc.bigImages, 2);
  const [w] = wasteWarnings({ ...clean, acc });
  assert.deepEqual({ k: w.k, n: w.n }, { k: 'image', n: 2 });
});

test('every warning carries an English fallback text', () => {
  const all = wasteWarnings({ peakContext: 200_000, toolCalls: 90, lastText: '', acc: { bigResults: 4, worstLen: 50_000, worstTool: 'Bash', bigImages: 3 } });
  assert.deepEqual(all.map((w) => w.k), ['ctx', 'steps', 'output', 'image']);
  for (const w of all) assert.match(w.t, /^[\x20-\x7E]+$/, `ASCII English text for ${w.k}`);
});
