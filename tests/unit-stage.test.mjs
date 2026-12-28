// The board's column of a unit, from evidence: plan, agent, verify.json, the running marker and the reviewer's report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, tempDir, finalText, userText } from './helpers/fixture.mjs';
import { buildRun, findRuns } from '../monitor/agent-monitor-runs.mjs';
import { readRunSheet } from '../monitor/run-sheet.mjs';
import { parseTranscript, verdictOf } from '../monitor/transcript-parse.mjs';
import { isTesting, runningFile } from '../monitor/unit-stage.mjs';

const at = (minute) => `2026-01-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

/** A run folder; each unit: { status, depends, gate, kind, check }. `verify` becomes verify.json. */
function sheetOf(units, verify) {
  const dir = path.join(tempDir(), 'plans', 'r1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plan.md'), ['| # | Phase | Status | Agent | Owns | Depends |', '|---|---|---|---|---|---|',
    ...units.map((u, i) => `| ${i + 1} | Unit ${i + 1} | ${u.status || 'pending'} | crew-dev | src/${i} | ${u.depends || '-'} |`)].join('\n'));
  units.forEach((u, i) => fs.writeFileSync(path.join(dir, `phase-0${i + 1}-x.md`), [`- Status: ${u.status || 'pending'}`, ...(u.gate ? [`- Gate: ${u.gate}`] : []),
    `- Kind: ${u.kind || 'code'}`, ...(u.check === false ? [] : ['- Check: `npm test`']), '## Steps', '- [ ] one', '- [ ] two'].join('\n')));
  if (verify) fs.writeFileSync(path.join(dir, 'verify.json'), JSON.stringify({ version: 1, units: verify }));
  return readRunSheet(path.join(dir, 'plan.md'));
}
const ref = (sheet, n = 1) => ({ planPath: sheet.planFile, unit: `U${n}` });
const builder = (sheet, over = {}) => ({ id: 'b', status: 'finished', startedAt: at(0), lastAt: at(10), progress: { total: 2, states: ['done', 'done'] }, marks: [], runRef: ref(sheet), ...over });
const reviewer = (sheet, over = {}) => ({ id: 'r', status: 'finished', startedAt: at(20), lastAt: at(25), marks: [], reviewRef: ref(sheet), verdict: null, ...over });
const record = (ok, minute = 15) => ({ at: at(minute), kind: 'checks', ok, checks: [{ cmd: 'npm test', exit: ok ? 0 : 1 }] });
const place = (sheet, agents = []) => { const s = buildRun(sheet, agents).units[0].stage; return s.state ? `${s.col}/${s.state}` : s.col; };
const inProgress = [{ status: 'in-progress' }];

test('backlog until every dependency is completed, then ready', () => {
  const run = buildRun(sheetOf([{ status: 'completed', gate: 'ok' }, { depends: '1' }, { depends: '1, 2' }]), []);
  assert.deepEqual(run.units.map((u) => [u.stage.col, u.stage.waits]), [['done', []], ['ready', []], ['backlog', [2]]]);
});

test('a live builder is in progress; blocked, stopped or a failed step needs you', () => {
  const s = sheetOf(inProgress);
  assert.equal(place(s, [builder(s, { status: 'running' })]), 'doing');
  assert.equal(place(s, [builder(s, { status: 'quiet' })]), 'doing');
  assert.equal(place(s), 'doing', 'marked in progress in the plan, no agent seen');
  assert.equal(place(s, [builder(s, { status: 'stopped' })]), 'need');
  assert.equal(place(s, [builder(s, { progress: { total: 2, states: ['done', 'failed'] } })]), 'need');
  assert.equal(place(sheetOf([{ status: 'blocked' }])), 'need');
});

test('a finished builder waits in testing; a failed check stays there and says why; a pass moves on to review', () => {
  const s = sheetOf(inProgress), failed = sheetOf(inProgress, { 1: [record(true, 12), record(false)] }), passed = sheetOf(inProgress, { 1: [record(false, 12), record(true)] });
  assert.equal(place(s, [builder(s)]), 'test/waiting');
  assert.equal(place(failed, [builder(failed)]), 'test/failed');
  assert.equal(buildRun(failed, [builder(failed)]).units[0].stage.why, 'npm test: exit 1');
  assert.equal(place(passed, [builder(passed)]), 'review/waiting');
});

test('a result older than the builder\'s last word proves nothing about the new work', () => {
  const s = sheetOf(inProgress, { 1: [record(true, 5)] });
  assert.equal(place(s, [builder(s)]), 'test/waiting');
  const t = sheetOf(inProgress, { 1: [record(true)] });
  assert.equal(place(t, [builder(t), reviewer(t, { startedAt: at(5), verdict: 'fail' })]), 'review/waiting', 'an old review does not count either');
});

test('review: running, passed or failed from the newest reviewer; it never replaces a missing test', () => {
  const s = sheetOf(inProgress, { 1: [record(true)] });
  assert.equal(place(s, [builder(s), reviewer(s, { status: 'running' })]), 'review/running');
  assert.equal(place(s, [builder(s), reviewer(s, { verdict: 'pass' })]), 'review/passed');
  assert.equal(place(s, [builder(s), reviewer(s, { verdict: 'fail' }), reviewer(s, { id: 'r2', startedAt: at(30), verdict: 'pass' })]), 'review/passed');
  assert.equal(place(s, [builder(s), reviewer(s, { verdict: 'fail' })]), 'review/failed');
  assert.equal(place(s, [builder(s), reviewer(s)]), 'review/waiting', 'no verdict is not a pass');
  const again = sheetOf(inProgress, { 1: [record(true), record(true, 40)] });
  assert.equal(place(again, [builder(again), reviewer(again, { verdict: 'fail' })]), 'review/waiting', 'tested again after that review');
  const untested = sheetOf(inProgress);
  assert.equal(place(untested, [builder(untested), reviewer(untested, { verdict: 'pass' })]), 'test/waiting');
});

test('work judged by scores goes to review, not testing', () => {
  const brief = [{ status: 'in-progress', kind: 'marketing', check: false }];
  const score = (ok) => ({ 1: [{ at: at(15), kind: 'score', ok, scores: { clarity: 5, fit: ok ? 4 : 2 } }] });
  const s = sheetOf(brief), low = sheetOf(brief, score(false)), good = sheetOf(brief, score(true));
  assert.equal(place(s, [builder(s)]), 'review/waiting');
  assert.equal(place(low, [builder(low)]), 'review/failed');
  assert.equal(buildRun(low, [builder(low)]).units[0].stage.why, 'fit=2');
  assert.equal(place(good, [builder(good)]), 'review/passed');
});

test('a damaged verify.json does not break the board', () => {
  const s = sheetOf(inProgress);
  for (const text of ['{oops', 'null', '{"units":[]}', '{"units":{"1":"x"}}']) {
    fs.writeFileSync(path.join(s.dir, 'verify.json'), text);
    assert.equal(place(s, [builder(s)]), 'test/waiting', text);
  }
});

test('testing now: only while the marker\'s process lives', () => {
  const s = sheetOf(inProgress);
  const mark = (pid, time = new Date().toISOString()) => fs.writeFileSync(runningFile(s.dir, 1), JSON.stringify({ pid, at: time }));
  mark(process.pid);
  assert.equal(place(s, [builder(s)]), 'test/running');
  mark(process.pid, at(0));
  assert.equal(isTesting(s.dir, 1), false, 'a leftover from long ago');
  mark(spawnSync(process.execPath, ['-e', '']).pid);
  assert.equal(place(s, [builder(s)]), 'test/waiting');
});

test('crew-verify leaves the marker only while its checks run, also when it is stopped', async () => {
  const project = tempDir(), dir = path.join(project, 'plans', 'r1'), plan = path.join(dir, 'plan.md');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(plan, '| # | Phase | Status | Agent | Owns |\n|---|---|---|---|---|\n| 1 | A | pending | crew-dev | a.js |\n');
  fs.writeFileSync(path.join(dir, 'phase-01-a.md'), '- Status: pending\n- Calls: 5\n- Check: `until [ -f go ]; do sleep 0.05; done`\n\n## Steps\n- [ ] one\n- [ ] two\n');
  fs.writeFileSync(path.join(project, 'a.js'), '');
  const options = { cwd: project, env: { ...process.env, HOME: project, CLAUDE_PROJECT_DIR: '', AGENT_CREW_TMP: path.join(project, '.tmp'), AGENT_CREW_CHECK_TIMEOUT_MS: '20000' } };
  const script = (name) => path.join(ROOT, 'scripts', name);
  spawnSync(process.execPath, [script('crew-preflight.mjs'), plan], options);
  const start = async () => {
    const child = spawn(process.execPath, [script('crew-verify.mjs'), plan, '1'], { ...options, stdio: 'ignore' });
    const ended = new Promise((resolve) => child.once('exit', resolve));
    for (let i = 0; i < 200 && !isTesting(dir, 1); i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(isTesting(dir, 1), true);
    return { child, ended };
  };
  const stopped = await start();
  stopped.child.kill('SIGTERM');
  await stopped.ended;
  assert.equal(fs.existsSync(runningFile(dir, 1)), false);
  const { ended } = await start();
  fs.writeFileSync(path.join(project, 'go'), '');
  assert.equal(await ended, 0);
  assert.equal(fs.existsSync(runningFile(dir, 1)), false);
});

test('Review: line links a reviewer and its verdict, without making it a builder', () => {
  const parse = (first, report) => parseTranscript([userText(`${first}\nCheck the diff`, 5), finalText(report, 1)]);
  const p = parse('Review: /w/plans/r1/plan.md U2', '**Spec: PASS**\n- Quality: FAIL\na.js:3 blocker');
  assert.deepEqual([p.runRef, p.reviewRef, p.verdict], [null, { planPath: '/w/plans/r1/plan.md', unit: 'U2' }, 'fail']);
  const b = parse('Run: /w/plans/r1/plan.md U2', 'Spec: PASS');
  assert.deepEqual([b.runRef?.unit, b.reviewRef, b.verdict], ['U2', null, null]);
  assert.deepEqual(['Spec: PASS\nQuality: PASS', 'Score: clarity=4, fit=5', 'Score: clarity=4, fit=3', 'looks good', ''].map(verdictOf), ['pass', 'pass', 'fail', null, null]);
});

test('a plan known only from its reviewer is still found', () => {
  const s = sheetOf(inProgress);
  assert.equal(findRuns({ roots: [], agents: [reviewer(s)] }).runs.length, 1);
  assert.equal(findRuns({ roots: [], agents: [reviewer(s, { status: 'running' })] }).runs[0].live, true);
});
