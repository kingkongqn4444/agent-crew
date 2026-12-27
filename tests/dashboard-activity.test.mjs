// The `activity` block of /api/state: cells for the newest actions and per-session counts, built without files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildActivity } from '../monitor/agent-monitor-activity.mjs';

const NOW = Date.parse('2026-12-27T12:00:00.000Z');
const at = (secAgo) => new Date(NOW - secAgo * 1000).toISOString();
const act = (secAgo, extra = {}) => ({ kind: 'read', startAt: at(secAgo), endAt: at(secAgo - 1), ok: true, target: 'secret.ts', label: 'x', ...extra });
const agent = (id, actions, status = 'running', session = 'S1') => ({ id, session, status, actions });
const build = (list, hours = 6) => buildActivity(list, { now: NOW, hours });

test('cells are oldest first across agents and point into `agents`; they hold no targets or labels', () => {
  const out = build([agent('a', [act(30, { kind: 'edit' }), act(10)]), agent('idle', []), agent('b', [act(20, { kind: 'test' })])]);
  assert.deepEqual(out.cells.map(([i, t, s, k]) => [out.agents[i], (NOW - t) / 1000, s, k]),
    [['a', 30, 1, 'edit'], ['b', 20, 1, 'test'], ['a', 10, 1, 'read']]);
  assert.deepEqual(out.agents, ['a', 'b']);
  assert.ok(out.cells.every((c) => c.length === 4));
});

test('only the newest 1200 actions become cells, while the buckets count all of them', () => {
  const out = build([agent('old', [act(5000)]), agent('a', Array.from({ length: 1200 }, (_, i) => act(1200 - i)))]);
  assert.equal(out.cells.length, 1200);
  assert.deepEqual(out.agents, ['a']);
  assert.equal(out.cells[0][1], NOW - 1200_000);
  assert.equal(out.cells.at(-1)[1], NOW - 1000);
  assert.equal(Object.values(out.buckets.S1).reduce((a, b) => a + b), 1201);
});

test('state codes: 0 running, 1 ok, 2 failed, 3 unknown', () => {
  const open = { endAt: null, ok: null };
  const codes = (status, extra) => build([agent('a', [act(5, extra)], status)]).cells[0][2];
  assert.equal(codes('running', open), 0);
  assert.equal(codes('quiet', open), 0);
  assert.equal(codes('running', {}), 1);
  assert.equal(codes('finished', { ok: false }), 2);
  assert.equal(codes('running', { ok: null }), 3); // ended, outcome not said
  assert.equal(codes('running', { ...open, abandoned: true }), 3);
  assert.equal(codes('stopped', open), 3);
  assert.equal(codes('finished', open), 3);
});

test('actions outside the --hours window or without a valid start are skipped', () => {
  const out = build([agent('a', [act(2 * 3600), act(60), act(30, { startAt: null }), act(20, { startAt: 'soon' })])], 1);
  assert.deepEqual(out.cells.map((c) => (NOW - c[1]) / 1000), [60]);
  assert.deepEqual(Object.values(out.buckets.S1), [1]);
});

test('buckets are counted per session in two-minute steps', () => {
  const out = build([agent('a', [act(250), act(10), act(5)]), agent('b', [act(10)], 'running', 'S2')]);
  const key = (sec) => Math.floor((NOW - sec * 1000) / 120_000);
  assert.equal(out.step, 120_000);
  assert.deepEqual(out.buckets, { S1: { [key(250)]: 1, [key(10)]: 2 }, S2: { [key(10)]: 1 } });
});
