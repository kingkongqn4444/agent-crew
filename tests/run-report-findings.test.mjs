// Which runs are listed, what counts as done or failed, live session status, kill notices and repeated notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { tempDir, dashed, writeSession, writeJsonl, iso, killNotice, MONITOR } from './helpers/fixture.mjs';
import { buildUnit, findRuns } from '../monitor/agent-monitor-runs.mjs';
import { killNoticeAt, listSessions } from '../monitor/agent-monitor-sessions.mjs';

function plan(root, name, minutesAgo = 0, file = 'plan.md') {
  const dir = path.join(root, 'plans', name);
  fs.mkdirSync(dir, { recursive: true });
  const full = path.join(dir, file);
  fs.writeFileSync(full, '| # | Phase | Status |\n|---|---|---|\n| 1 | A | in-progress |\n');
  const t = new Date(Date.now() - minutesAgo * 60_000);
  fs.utimesSync(full, t, t);
  return full;
}
const agent = (planPath, status = 'running') => ({ id: 'z', status, startedAt: iso(1), runRef: { planPath, unit: 'U1' }, progress: null, marks: [] });
const listed = (args) => findRuns(args).runs.map((r) => r.name);

test('the plan named by an agent is listed even when no root leads to it', () => {
  const root = tempDir();
  assert.deepEqual(listed({ roots: [path.join(root, 'src')], agents: [agent(plan(root, 'deep'))] }), ['deep']);
  const other = plan(root, 'other', 0, 'notes.md');
  assert.deepEqual(listed({ roots: [], agents: [agent(other), agent('plans/deep/plan.md'), agent(path.join(root, 'no', 'plan.md'))] }), []);
  fs.mkdirSync(path.join(root, 'd', 'plan.md'), { recursive: true });
  assert.deepEqual(listed({ roots: [], agents: [agent(path.join(root, 'd', 'plan.md'))] }), []);
});

test('a run with a running or quiet agent survives the newest-8 cut', () => {
  const live = tempDir(), busy = tempDir();
  const files = ['running', 'quiet'].map((s) => [plan(live, s, 600), s]);
  for (let i = 0; i < 9; i++) plan(busy, `p${i}`, i);
  const names = listed({ roots: [live, busy], agents: files.map(([f, s]) => agent(f, s)) });
  assert.equal(names.length, 8);
  assert.ok(names.includes('running') && names.includes('quiet'));
});

const unit = (status, ticks) => ({ n: 1, name: 'x', status, owns: [], depends: [], gate: null, file: null, steps: ticks.map((done, i) => ({ text: `s${i}`, done })) });

test('a ticked step is done without a mark; the blocked step is the first neither done nor ticked', () => {
  const states = (u, attempts) => buildUnit(u, attempts).steps.map((s) => s.state);
  assert.deepEqual(states(unit('in-progress', [true, false])), ['done', 'todo']);
  assert.deepEqual(states(unit('blocked', [true, true, false])), ['done', 'done', 'failed']);
  const doing = { status: 'running', progress: { total: 3, states: ['doing', 'todo', 'todo'] }, marks: [] };
  assert.deepEqual(states(unit('blocked', [true, false, false]), [doing]), ['doing', 'failed', 'todo']);
});

test('session status follows the clock even when the file is unchanged', (t) => {
  const dir = path.join(tempDir(), dashed('/w'));
  fs.mkdirSync(dir, { recursive: true });
  writeSession(dir, 's1', { title: 't', prompt: 'p', cwd: '/w', end: false }, 1);
  assert.equal(listSessions(dir, 1440)[0].status, 'running');
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 3 * 3600_000);
  assert.equal(listSessions(dir, 1440)[0].status, 'idle');
});

test('kill notices come from the notification header, not from quoted report text', () => {
  const dir = tempDir();
  const quoted = killNotice('done1', 'tu-done', 1, 'completed');
  quoted.content = quoted.content.replace('</task-notification>', '<summary>s</summary>\n<result>looks for <status>failed</status> <task-id>other</task-id></result>\n</task-notification>');
  const real = killNotice('dead1', 'tu-dead', 1, 'failed');
  real.content = real.content.replace('</task-notification>', '<result>about <task-id>bystander</task-id></result>\n</task-notification>');
  writeJsonl(path.join(dir, 'k.jsonl'), [quoted, real]);
  listSessions(dir, 1440);
  assert.equal(killNoticeAt('done1', 'tu-done', 'other', 'bystander'), null);
  assert.ok(killNoticeAt('dead1'));
  assert.ok(killNoticeAt('tu-dead'));
});

test('a note shared by consecutive steps is shown once, under the last of them', () => {
  const stub = { addEventListener() {} };
  const ctx = vm.createContext({ tr: (k) => k, esc: (s) => String(s), $: () => stub, role: (r) => r, live: () => false });
  vm.runInContext(fs.readFileSync(path.join(MONITOR, 'monitor-run-report.js'), 'utf8'), ctx);
  ctx.input = { n: 1, name: 'x', owns: [], depends: [], attempts: [], state: 'running', steps: ['range', 'range', 'other', 'range'].map((note, i) => ({ text: `s${i}`, state: 'done', note })) };
  const html = vm.runInContext('unitCard(input)', ctx);
  assert.deepEqual([...html.matchAll(/s(\d)(?:<small>(\w+)<\/small>)?<\/span>/g)].map((m) => [m[1], m[2] || '']), [['0', ''], ['1', 'range'], ['2', 'other'], ['3', 'range']]);
});
