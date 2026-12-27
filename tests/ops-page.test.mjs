// Live ops page: bars, lines, grid placement, filter and escaping, run in a VM with a tiny fake page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { MONITOR } from './helpers/fixture.mjs';

const FILES = ['monitor-i18n.js', 'monitor-sessions.js', 'monitor.js', 'monitor-side-panels.js', 'monitor-ops-grid.js', 'monitor-ops.js'];

function load() {
  const el = { addEventListener() {}, dataset: {} };
  const ctx = vm.createContext({
    location: { search: '' }, navigator: { language: 'en' }, URLSearchParams, localStorage: { getItem: () => null, setItem() {} },
    document: { documentElement: {}, getElementById: () => el, querySelectorAll: () => [], addEventListener() {} },
    window: { addEventListener() {} },
  });
  vm.runInContext(FILES.map((f) => fs.readFileSync(path.join(MONITOR, f), 'utf8')).join('\n;\n'), ctx);
  return (expr) => vm.runInContext(expr, ctx);
}
const json = (run, expr) => JSON.parse(run(`JSON.stringify(${expr})`));
const STEP = 120_000, NOW = 1_800_000_000_000;

test('bars: 90 at most, on fixed clock boundaries, nothing lost', () => {
  const run = load();
  for (const hours of [3, 6, 24]) {
    const counts = {}, t0 = NOW - hours * 3600_000;
    for (let k = Math.ceil(t0 / STEP); k <= NOW / STEP; k++) counts[k] = 1;
    const { size, bars } = json(run, `mergeBuckets(${JSON.stringify(counts)}, ${STEP}, ${t0}, ${NOW})`);
    assert.ok(bars.length <= 90 && bars.length > 40, `${hours}h: ${bars.length}`);
    assert.ok(bars.every((b) => b.t % size === 0));
    assert.equal(bars.reduce((s, b) => s + b.n, 0), Object.keys(counts).length);
    assert.equal(json(run, `mergeBuckets({}, ${STEP}, ${t0 + 7000}, ${NOW + 7000})`).size, size);
  }
});

test('bucket counts follow the chosen session', () => {
  const run = load(), b = JSON.stringify({ a: { 1: 2, 2: 1 }, b: { 2: 4 } });
  assert.deepEqual(json(run, `bucketCounts(${b}, null)`), { 1: 2, 2: 5 });
  assert.deepEqual(json(run, `bucketCounts(${b}, 'a')`), { 1: 2, 2: 1 });
});

test('right now is the last complete 2-minute bucket; the peak is per minute too', () => {
  const run = load(), k = NOW / STEP;
  assert.deepEqual(json(run, `rateNow({ ${k - 1}: 5, ${k}: 40, ${k - 9}: 24 }, ${STEP}, ${NOW - 3600_000}, ${NOW})`), { now: 2.5, peak: 12 });
  assert.equal(json(run, `rateNow({}, ${STEP}, 0, ${NOW})`).now, 0);
});

test('y axis top is round and has a round middle', () => {
  const run = load();
  assert.deepEqual([0, 1, 7, 35, 101].map((n) => run(`niceTop(${n})`)), [2, 2, 8, 40, 200]);
});

test('agents at work over time comes from start and last activity', () => {
  const run = load();
  const agents = [{ startedAt: new Date(NOW - 100_000).toISOString(), lastAt: new Date(NOW - 60_000).toISOString(), status: 'finished' },
    { startedAt: new Date(NOW - 50_000).toISOString(), lastAt: new Date(NOW - 40_000).toISOString(), status: 'running' }];
  assert.deepEqual(json(run, `concurrencyLine(${JSON.stringify(agents)}, ${NOW - 100_000}, ${NOW}, 6)`), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(json(run, `concurrencyLine(${JSON.stringify(agents)}, ${NOW - 120_000}, ${NOW}, 4)`), [0, 1, 1, 1]);
});

test('cells follow session and window; identical actions get their own key', () => {
  const run = load();
  const act = JSON.stringify({ agents: ['a', 'b'], cells: [[0, 5, 1, 'read'], [0, 10, 1, 'read'], [0, 10, 1, 'read'], [1, 11, 0, 'edit']] });
  const byId = `new Map([['a', { id: 'a', session: 's' }], ['b', { id: 'b', session: 't' }]])`;
  assert.equal(run(`opsCells(${act}, ${byId}, 's', 8).length`), 2);
  assert.equal(run(`new Set(opsCells(${act}, ${byId}, null, 0).map((c) => c.key)).size`), 4);
});

test('cells keep their place; a full grid moves up by whole rows', () => {
  const run = load();
  run(`const cells = (from, to) => Array.from({ length: to - from }, (_, i) => ({ key: 'k' + (from + i), t: from + i }));
    const keys = (m) => m.slots.map((s) => s.c && s.c.key);`);
  run('let m = placeCells(null, cells(0, 14), 4, 3)'); // 12 fit
  assert.deepEqual(json(run, 'keys(m)'), ['k4', 'k5', 'k6', 'k7', 'k8', 'k9', 'k10', 'k11', 'k12', 'k13']);
  run('m = placeCells(m, cells(0, 16), 4, 3)');
  assert.equal(run('keys(m)[0]'), 'k4');
  assert.equal(run('keys(m).length'), 12);
  run('m = placeCells(m, cells(0, 17), 4, 3)');
  assert.deepEqual(json(run, '[keys(m)[0], keys(m).length]'), ['k8', 9]);
  run('m = placeCells(m, cells(10, 17), 4, 3)'); // k8, k9 left the window: their squares stay empty
  assert.deepEqual(json(run, 'keys(m).slice(0, 3)'), [null, null, 'k10']);
  run('m = placeCells(m, cells(12, 17), 4, 3)'); // the whole first row is empty now
  assert.equal(run('keys(m)[0]'), 'k12');
});

test('filter: status, warnings and search', () => {
  const run = load();
  run(`const list = [{ id: 'x1', status: 'running', description: 'Fix Login', agentType: 'crew-dev', model: 'claude-opus-5' },
    { id: 'x2', status: 'finished', description: 'Docs', agentType: '', model: 'claude-haiku-4', warnings: [{}] }]`);
  const ids = (s, q) => json(run, `filterAgents(list, '${s}', '${q}').map((a) => a.id)`);
  assert.deepEqual(ids('all', ''), ['x1', 'x2']);
  assert.deepEqual(ids('warn', ''), ['x2']);
  assert.deepEqual(ids('running', 'docs'), []);
  assert.deepEqual(ids('all', ' LOGIN '), ['x1']);
  assert.deepEqual(ids('all', 'haiku'), ['x2']);
  assert.deepEqual(ids('all', 'coder'), ['x1']);
});

test('agent text is escaped in the table; missing values are not made up', () => {
  const run = load();
  const html = run(`opsRow({ id: 'a"<', status: 'finished', description: '<img>', agentType: '<i>', model: '<u>', startedAt: null, lastAt: null })`);
  assert.doesNotMatch(html, /<img>|<i>|<u>|a"</);
  assert.match(html, /\?/);
});

test('without activity data the action numbers are unknown, not zero', () => {
  const run = load();
  const s = json(run, `opsStats({ now: new Date(${NOW}).toISOString() }, [], ${NOW - 3600_000}, null)`);
  assert.deepEqual([s.calls, s.rate, s.peak], ['?', '?', '?']);
});
