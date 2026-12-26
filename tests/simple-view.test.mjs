// Simple view: plain groups and the headline sentence, run in a VM with a tiny fake page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { MONITOR } from './helpers/fixture.mjs';

const read = (f) => fs.readFileSync(path.join(MONITOR, f), 'utf8');
function load(search = '', saved = null) {
  const el = { addEventListener() {}, dataset: {}, querySelectorAll: () => [] };
  const ctx = vm.createContext({
    location: { search }, URLSearchParams, localStorage: { getItem: () => saved, setItem() {} }, $: () => el, view: {},
    document: { body: el, documentElement: {}, querySelectorAll: () => [], addEventListener() {} }, window: { addEventListener() {} },
    esc: (s) => String(s).replace(/</g, '&lt;'), fmt: String, live: () => false, STEP_ICO: {}, nowText: () => '',
  });
  vm.runInContext(read('monitor-i18n.js') + read('monitor-simple-view.js'), ctx);
  return (expr) => vm.runInContext(expr, ctx);
}
const unit = (state, steps = ['todo']) => ({ n: 1, name: state, state, steps: steps.map((s) => ({ state: s, text: 'x <b>' })), depends: [], attempts: [] });
const say = (units, preflight = { state: 'ok', errors: [] }) => load()(`(() => { const r = ${JSON.stringify({ id: 'r', units, preflight })}; return headline(r, r.units.map(groupOf)); })()`)[0];

test('simple is the default; ?view= beats the saved choice; unknown values are ignored', () => {
  assert.equal(load()('pageView'), 'simple');
  assert.equal(load('', 'full')('pageView'), 'full');
  assert.equal(load('?view=simple', 'full')('pageView'), 'simple');
  assert.equal(load('?view=x')('pageView'), 'simple');
});

test('only a recorded gate counts as checked', () => {
  const run = load();
  const group = (u) => run(`groupOf(${JSON.stringify(u)})`);
  assert.deepEqual(['verified', 'unproven', 'finished', 'running', 'quiet', 'started', 'waiting', 'blocked', 'stopped'].map((s) => group(unit(s))),
    ['ok', 'said', 'said', 'doing', 'doing', 'doing', 'todo', 'need', 'need']);
  assert.equal(group(unit('finished', ['done', 'failed'])), 'need');
});

test('headline: problems first, then work, and never "all done" without proof', () => {
  assert.equal(say([unit('running'), unit('blocked')]), 'need');
  assert.equal(say([unit('running'), unit('verified')]), 'doing');
  assert.equal(say([unit('verified'), unit('verified')]), 'ok');
  assert.equal(say([unit('verified'), unit('unproven')]), 'said');
  assert.equal(say([unit('waiting'), unit('verified')]), 'todo');
  assert.equal(say([unit('waiting')], { state: 'fail', errors: ['x'] }), 'need');
});

test('plan text is escaped', () => {
  const html = load()(`simpleUnit({ id: 'r', units: [] }, ${JSON.stringify({ ...unit('blocked'), blocked: '<img>', name: '<i>' })}, null)`);
  assert.doesNotMatch(html, /<img>|<i>|x <b>/);
});
