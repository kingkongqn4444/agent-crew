// Run report: join of run sheet units with agents, honest step states, and the grouped log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { tempDir, MONITOR } from './helpers/fixture.mjs';
import { buildRun, findRuns } from '../monitor/agent-monitor-runs.mjs';
import { readRunSheet, sheetKey } from '../monitor/run-sheet.mjs';

/** A run folder with one unit per entry of `units`: { status, gate, blocked, ticked: [n] }, three steps each. */
function sheetOf(units, root = tempDir()) {
  const dir = path.join(root, 'plans', 'r1');
  fs.mkdirSync(dir, { recursive: true });
  const rows = units.map((u, i) => `| ${i + 1} | Unit ${i + 1} | ${u.status || 'pending'} |`);
  fs.writeFileSync(path.join(dir, 'plan.md'), ['---', 'title: "Checkout run"', '---', '| # | Phase | Status |', '|---|---|---|', ...rows].join('\n'));
  units.forEach((u, i) => fs.writeFileSync(path.join(dir, `phase-0${i + 1}-x.md`), [
    `- Status: ${u.status || 'pending'}`, ...(u.gate ? [`- Gate: ${u.gate}`] : []), ...(u.blocked ? [`- Blocked: ${u.blocked}`] : []),
    '## Todo List', ...[1, 2, 3].map((n) => `- [${u.ticked?.includes(n) ? 'x' : ' '}] step ${n}`)].join('\n')));
  return readRunSheet(path.join(dir, 'plan.md'));
}
const agent = (sheet, n, over = {}) => ({
  id: `a${n}`, status: 'running', startedAt: '2026-01-01T10:00:00Z', agentType: 'crew:crew-dev', progress: null, marks: [],
  runRef: { planPath: sheet.planFile, unit: `U${n}` }, ...over,
});
const progress = (...states) => ({ total: states.length, states });
const states = (unit) => unit.steps.map((s) => s.state);
const unit = (status, over) => {
  const sheet = sheetOf([status]);
  return buildRun(sheet, over ? [agent(sheet, 1, over)] : []).units[0];
};

test('before launch every unit and step is listed and unticked', () => {
  const run = buildRun(sheetOf([{}, {}]), []);
  assert.equal(run.title, 'Checkout run');
  assert.deepEqual(run.units.map((u) => [u.state, ...states(u)]), [['waiting', 'todo', 'todo', 'todo'], ['waiting', 'todo', 'todo', 'todo']]);
  assert.deepEqual(run.counts, { steps: 6, said: 0, units: 2, verified: 0 });
  assert.equal(run.preflight.state, 'missing');
});

test('agent marks tick "says done", doing and failed, with the note; agent says done is not verified', () => {
  const u = unit({ status: 'in-progress' }, { progress: progress('done', 'failed', 'doing'), marks: [{ n: 2, total: 3, ok: false, text: 'no key' }] });
  assert.deepEqual(states(u), ['done', 'failed', 'doing']);
  assert.equal(u.steps[1].note, 'no key');
  assert.equal(u.state, 'running');
});

test('completed + Gate verifies only marked or ticked steps', () => {
  const u = unit({ status: 'completed', gate: 'npm test 12/12', ticked: [2] }, { status: 'finished', progress: progress('done', 'todo', 'todo') });
  assert.equal(u.state, 'verified');
  assert.deepEqual(states(u), ['verified', 'verified', 'todo']);
  assert.equal(u.unreported, 1);
});

test('completed without Gate is not proof', () => {
  const u = unit({ status: 'completed', ticked: [1] }, { status: 'finished', progress: progress('done', 'done', 'todo') });
  assert.equal(u.state, 'unproven');
  assert.deepEqual(states(u), ['done', 'done', 'todo']);
});

test('a finished agent with unmarked steps is reported, never ticked', () => {
  const u = unit({ status: 'in-progress' }, { status: 'finished', progress: progress('done', 'todo', 'todo') });
  assert.deepEqual([u.state, u.unreported, ...states(u)], ['finished', 2, 'done', 'todo', 'todo']);
});

test('a blocked unit shows the reason and fails its first unfinished step', () => {
  const u = unit({ status: 'blocked', blocked: 'no API key' }, { status: 'finished', progress: progress('done', 'todo', 'todo') });
  assert.deepEqual([u.state, u.blocked, ...states(u)], ['blocked', 'no API key', 'done', 'failed', 'todo']);
});

test('no marks: activity view, nothing ticked', () => {
  const u = unit({ status: 'in-progress' }, {});
  assert.deepEqual([u.noMarks, u.notice, ...states(u)], [true, null, 'todo', 'todo', 'todo']);
});

test('a step count that differs from the sheet gives a notice and no ticks', () => {
  const u = unit({ status: 'in-progress' }, { progress: progress('done', 'done', 'doing', 'todo', 'todo'), marks: [{ n: 1, total: 5, ok: true, text: 'x' }] });
  assert.deepEqual([u.notice, ...states(u)], [{ total: 5, expected: 3 }, 'todo', 'todo', 'todo']);
  assert.equal(u.steps[0].note, '');
});

test('a stopped agent has no step in progress; quiet keeps it', () => {
  const p = { progress: progress('done', 'doing', 'todo') };
  assert.deepEqual(states(unit({ status: 'in-progress' }, { ...p, status: 'stopped' })), ['done', 'todo', 'todo']);
  assert.deepEqual(states(unit({ status: 'in-progress' }, { ...p, status: 'quiet' })), ['done', 'doing', 'todo']);
});

test('the latest attempt drives the ticks; older ones stay in history; other runs do not join', () => {
  const sheet = sheetOf([{ status: 'in-progress' }]);
  const run = buildRun(sheet, [
    agent(sheet, 1, { id: 'new', startedAt: '2026-01-01T11:00:00Z', progress: progress('doing', 'todo', 'todo') }),
    agent(sheet, 1, { id: 'old', status: 'stopped', progress: progress('done', 'done', 'done') }),
    agent(sheet, 1, { id: 'other', startedAt: '2026-01-01T12:00:00Z', runRef: { planPath: '/x/plans/z/plan.md', unit: 'U1' } }),
  ]);
  assert.equal(run.units[0].agentId, 'new');
  assert.deepEqual(run.units[0].attempts.map((a) => a.id), ['old', 'new']);
  assert.deepEqual(states(run.units[0]), ['doing', 'todo', 'todo']);
});

test('preflight is out of date by sheetKey, not by time', () => {
  const sheet = sheetOf([{}]);
  const file = path.join(sheet.dir, 'preflight.json');
  const write = (key, ok) => fs.writeFileSync(file, JSON.stringify({ sheetKey: key, ok, errors: ok ? [] : [{ message: 'bad' }], warnings: [], units: [{ n: 1, estimate: { readTokens: 9, toolCalls: 3, n: 5, scope: 'all projects' } }] }));
  write(sheetKey(sheet), true);
  const ok = buildRun(sheet, []);
  assert.equal(ok.preflight.state, 'ok');
  assert.equal(ok.units[0].estimate.toolCalls, 3);
  write('0000', true);
  assert.equal(buildRun(sheet, []).preflight.state, 'stale');
  write(sheetKey(sheet), false);
  assert.deepEqual(buildRun(sheet, []).preflight.errors, ['bad']);
});

test('findRuns searches every root; default is the newest plan with a running agent, --plan wins', () => {
  const a = sheetOf([{}]), b = sheetOf([{}]);
  fs.utimesSync(a.planFile, new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
  const roots = [a, b].map((s) => path.resolve(s.dir, '../..'));
  const newest = findRuns({ roots, agents: [] });
  assert.equal(newest.runs.length, 2);
  assert.equal(newest.runId, newest.runs[0].id);
  assert.equal(newest.runs[0].planFile, b.planFile);
  assert.match(newest.runId, /^[0-9a-f]{12}$/);
  const running = findRuns({ roots, agents: [agent(a, 1)] });
  assert.equal(running.runs.find((r) => r.id === running.runId).planFile, a.planFile);
  const given = findRuns({ roots: [roots[1]], agents: [], planArg: a.planFile });
  assert.equal(given.runs.find((r) => r.id === given.runId).planFile, a.planFile);
  assert.deepEqual(findRuns({ roots: ['/nowhere'], agents: [] }), { runs: [], runId: null });
});

/** Load the log script in a VM with a stub dictionary. */
const logScript = () => {
  const ctx = vm.createContext({ tr: (k, ...a) => [k, ...a].join(' '), esc: (s) => String(s), document: { addEventListener() {} } });
  vm.runInContext(fs.readFileSync(path.join(MONITOR, 'monitor-agent-log.js'), 'utf8'), ctx);
  return (expr, value) => { ctx.input = value; return JSON.parse(vm.runInContext(`JSON.stringify(${expr})`, ctx)); };
};
const act = (kind, target, over = {}) => ({ kind, target, label: '', step: 1, ok: true, exitCode: null, startAt: '2026-01-01T10:00:00Z', endAt: '2026-01-01T10:00:02Z', ...over });

test('log: reads fold into one line, repeats by target, failures and unknown results stay apart', () => {
  const groups = logScript()('groupActions(input)', [
    act('read', 'a.ts', { step: null }), act('read', 'b.ts', { step: null }), act('read', 'a.ts', { step: null }),
    act('edit', 'o.ts'), act('edit', 'o.ts'), act('edit', 'o.ts'),
    act('test', 'npm test', { ok: false, exitCode: 1 }), act('test', 'npm test'), act('test', 'npm test', { ok: null }),
  ]);
  assert.deepEqual(groups.map((g) => g.step), [null, 1]);
  assert.deepEqual(groups[0].lines.map((l) => [l.kind, l.count, l.targets.length]), [['read', 3, 2]]);
  assert.deepEqual(groups[1].lines.map((l) => [l.kind, l.ok, l.count]), [['edit', true, 3], ['test', false, 1], ['test', true, 1], ['test', null, 1]]);
});

test('log: an unknown result never reads as passed', () => {
  const run = logScript();
  assert.match(run('lineTitle(input)', { kind: 'test', ok: null, count: 1, targets: ['npm test'], ms: 0 }), /res\.unknown/);
  assert.doesNotMatch(run('lineTitle(input)', { kind: 'test', ok: null, count: 1, targets: ['npm test'], ms: 0 }), /res\.ok/);
});
