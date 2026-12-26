// What crew-close remembers (.claude/crew-history.jsonl) and when it asks for a lesson.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT, tempDir, dashed, writeAgent, userText, finalText } from './helpers/fixture.mjs';
import { writeLessonBlock } from '../scripts/crew-lessons-file.mjs';
import { appendHistory, readHistory } from '../scripts/crew-history.mjs';

const TMP = tempDir();
const HISTORY = '.claude/crew-history.jsonl', LESSONS = '.claude/crew-lessons.md';

/** A git project with one unit whose check passes once src/ok exists. */
function setup({ learning = true, ok = true } = {}) {
  const home = fs.mkdtempSync(path.join(TMP, 'home-')), project = fs.mkdtempSync(path.join(TMP, 'proj-'));
  const write = (f, text) => { fs.mkdirSync(path.dirname(path.join(project, f)), { recursive: true }); fs.writeFileSync(path.join(project, f), text); };
  const read = (f) => (fs.existsSync(path.join(project, f)) ? fs.readFileSync(path.join(project, f), 'utf8') : null);
  write('plans/r1/plan.md', '| # | Phase | Status | Agent | Owns |\n|---|---|---|---|---|\n| 1 | Order API | pending | crew-dev | src/** |\n');
  write('plans/r1/phase-01-a.md', '- Status: pending\n- Calls: 5\n- Kind: code\n- Check: `true`\n- Check: `test -f src/ok`\n\n## Steps\n- [ ] one\n');
  write('src/a.js', 'one\n');
  if (ok) write('src/ok', '');
  if (learning) write(LESSONS, '# Crew lessons\n');
  spawnSync('git', ['init', '-q'], { cwd: project });
  const plan = path.join(project, 'plans', 'r1', 'plan.md');
  const cli = (script, ...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), plan, ...args],
    { cwd: project, encoding: 'utf8', env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: '', AGENT_CREW_TMP: path.join(project, '.tmp') } });
  cli('crew-preflight.mjs');
  const verify = () => cli('crew-verify.mjs', '1');
  const close = (...args) => cli('crew-close.mjs', '1', ...args);
  const lines = () => (read(HISTORY) || '').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const agent = (id, ctx) => writeAgent(path.join(home, '.claude', 'projects', dashed(project)), 's1', id, { agentType: 'crew-dev' },
    [userText(`Run: ${plan} U1\nDo it.`, 5), finalText('done', 4, ctx)], 30);
  const state = () => read('plans/r1/plan.md') + read('plans/r1/phase-01-a.md') + read(LESSONS) + read(HISTORY);
  /** Change the brief or the plan, then preflight again. */
  const edit = (f, a, b) => { write(f, read(f).replace(a, b)); cli('crew-preflight.mjs'); };
  const closing = (n, args, env = {}) => new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'crew-close.mjs'), plan, String(n), ...args],
      { cwd: project, env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: '', ...env } });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (status) => resolve({ status, err }));
  });
  return { project, write, read, verify, close, lines, agent, state, edit, closing, cli };
}

test('first-try pass: one record, no lesson asked, history hidden from git', () => {
  const s = setup();
  s.agent('a1', 300_000);
  s.agent('a2', 200_000);
  assert.equal(s.verify().status, 0);
  const r = s.close();
  assert.equal(r.status, 0, r.stderr);
  const [rec] = s.lines();
  console.log('first-try record', JSON.stringify(rec));
  assert.match(rec.at, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual({ ...rec, at: 0 }, {
    v: 1, at: 0, plan: 'plans/r1/plan.md', unit: 1, name: 'Order API', kind: 'code', agent: 'crew-dev', result: 'completed',
    failedChecks: 0, failedCommands: [], rounds: 1, tokens: 500_000, agents: 2,
  });
  assert.equal(s.read('.git/info/exclude').split('\n').filter((l) => l === HISTORY).length, 1);
  assert.equal(s.read('.gitignore'), null);
});

test('retry: a lesson or a reason is required; nothing is written without it', () => {
  const s = setup({ ok: false });
  assert.equal(s.verify().status, 1);
  s.write('src/ok', '');
  assert.equal(s.verify().status, 0);
  const before = s.state();
  for (const args of [[], ['--no-lesson', ' '], ['--lesson', ''], ['--lesson', 'a -> b', '--no-lesson', 'why']]) {
    const r = s.close(...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--(no-)?lesson/);
  }
  assert.equal(s.state(), before);
  const r = s.close('--lesson', 'the marker file was missing -> create src/ok before checking');
  assert.equal(r.status, 0, r.stderr);
  assert.match(s.read(LESSONS), /create src\/ok before checking/);
  const [rec] = s.lines();
  console.log('retry record', JSON.stringify(rec));
  assert.deepEqual([rec.result, rec.failedChecks, rec.failedCommands, rec.rounds, rec.tokens, rec.agents],
    ['completed', 1, ['test -f src/ok'], 2, null, null]);
});

test('blocked and unproven are recorded; closing twice keeps the later result', () => {
  const s = setup();
  assert.equal(s.close('--blocked', 'API down').status, 2);
  const r = s.close('--blocked', 'API down', '--no-lesson', 'outage, nothing to learn');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(s.lines()[0].result, 'blocked');
  assert.equal(s.close('--unproven', 'docs only').status, 0);
  assert.deepEqual(s.lines().map((l) => l.result), ['blocked', 'unproven']);
  assert.deepEqual(readHistory(s.project).records.map((l) => l.result), ['unproven']);
});

test('a refused lesson writes nothing', () => {
  const s = setup();
  const before = s.state();
  const r = s.close('--blocked', 'x', '--lesson', 'deploy failed -> use token=abcd1234efgh');
  assert.equal(r.status, 2, r.stdout);
  assert.equal(s.state(), before);
});

test('without the lessons file: as before, no history, --lesson refused', () => {
  const s = setup({ learning: false, ok: false });
  assert.equal(s.verify().status, 1);
  const no = s.close('--blocked', 'x', '--lesson', 'a -> b');
  assert.equal(no.status, 2);
  assert.match(no.stderr, /crew-lessons\.md/);
  s.write('src/ok', '');
  assert.equal(s.verify().status, 0);
  assert.equal(s.close().status, 0);
  assert.equal(s.read(HISTORY), null);
  assert.equal(s.read(LESSONS), null);
  assert.doesNotMatch(s.read('.git/info/exclude') || '', /crew-history/);
});

test('history that cannot be written: one warning, the close stands', () => {
  const s = setup();
  fs.mkdirSync(path.join(s.project, HISTORY));
  assert.equal(s.verify().status, 0);
  const r = s.close();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr.trim().split('\n').length, 1);
  assert.match(r.stderr, /history not saved/);
  assert.match(s.read('plans/r1/plan.md'), /completed/);
});

test('damaged lines are skipped and counted, and the next record stays readable', () => {
  const s = setup();
  s.write(HISTORY, '{"plan":"p","unit":1,"result":"blocked"}\n[]\nnot json\n{"plan":"p","un');
  appendHistory(s.project, { plan: 'p', unit: 2, result: 'completed' });
  const { records, skipped } = readHistory(s.project);
  assert.deepEqual(records.map((r) => r.unit), [1, 2]);
  assert.equal(skipped, 3);
});

test('at most 500 lines: the oldest are dropped', () => {
  const s = setup();
  s.write(HISTORY, Array.from({ length: 500 }, (_, i) => JSON.stringify({ plan: 'p', unit: i + 1 })).join('\n') + '\n');
  appendHistory(s.project, { plan: 'p', unit: 501 });
  const units = s.lines().map((l) => l.unit);
  assert.deepEqual([units.length, units[0], units.at(-1)], [500, 2, 501]);
  assert.deepEqual(fs.readdirSync(path.join(s.project, '.claude')).filter((f) => f.endsWith('.tmp')), []);
});

const PHASE = 'plans/r1/phase-01-a.md', PLAN = 'plans/r1/plan.md';

test('failed score rounds and commands no longer in the brief are not a retry and ask no lesson', () => {
  const s = setup();
  s.edit(PHASE, '`test -f src/ok`', '`tset -f src/ok`');
  assert.equal(s.verify().status, 1);
  s.edit(PHASE, '`tset -f src/ok`', '`test -f src/ok`');
  assert.equal(s.verify().status, 0);
  const r = s.close();
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([s.lines()[0].failedChecks, s.lines()[0].failedCommands, s.lines()[0].rounds], [0, [], 2]);

  const m = setup();
  m.edit(PHASE, '- Check: `true`\n- Check: `test -f src/ok`\n', '');
  assert.equal(m.cli('crew-verify.mjs', '1', '--score', 'fit=3').status, 1);
  assert.equal(m.cli('crew-verify.mjs', '1', '--score', 'fit=5').status, 0);
  const c = m.close();
  assert.equal(c.status, 0, c.stderr);
  assert.equal(m.lines()[0].failedChecks, 0);
});

test('escalation: each agent gets its own result; old records use the unit agent', () => {
  const s = setup({ ok: false });
  s.edit(PLAN, 'crew-dev', 'crew-run');
  assert.equal(s.verify().status, 1);
  assert.equal(s.verify().status, 1);
  s.edit(PLAN, 'crew-run', 'crew:crew-dev');
  s.write('src/ok', '');
  assert.equal(s.verify().status, 0);
  const r = s.close('--no-lesson', 'escalated');
  assert.equal(r.status, 0, r.stderr);
  const [rec] = s.lines();
  assert.deepEqual([rec.agent, rec.failedChecks, rec.failedCommands], ['crew:crew-dev', 0, []]);
  assert.deepEqual(rec.earlier, [{ agent: 'crew-run', failedChecks: 2, failedCommands: ['test -f src/ok'] }]);

  const file = 'plans/r1/verify.json';
  const old = JSON.parse(s.read(file));
  for (const record of old.units['1']) delete record.agent;
  s.write(file, JSON.stringify(old));
  assert.equal(s.close('--no-lesson', 'again').status, 0);
  assert.deepEqual([s.lines()[1].failedChecks, s.lines()[1].earlier], [2, undefined]);
});

test('completed removes the lessons block from the brief; blocked keeps it', () => {
  const s = setup();
  writeLessonBlock(path.join(s.project, PHASE), [{ text: 'x' }]);
  assert.equal(s.close('--blocked', 'x', '--no-lesson', 'y').status, 0);
  assert.match(s.read(PHASE), /crew-lessons/);
  assert.equal(s.close('--unproven', 'docs').status, 0);
  assert.doesNotMatch(s.read(PHASE), /crew-lessons|> - x/);
});

test('12 closes at once keep 12 rows and 12 history records', async () => {
  const s = setup();
  const ns = Array.from({ length: 12 }, (_, i) => i + 1);
  s.write(PLAN, '| # | Phase | Status |\n|---|---|---|\n' + ns.map((n) => `| ${n} | U${n} | pending |\n`).join(''));
  for (const n of ns) s.write(`plans/r1/phase-${String(n).padStart(2, '0')}-a.md`, '- Status: pending\n');
  const done = await Promise.all(ns.map((n) => s.closing(n, ['--unproven', 'x'], { AGENT_CREW_LOCK_WAIT_MS: '120000' })));
  assert.deepEqual(done.filter((d) => d.status !== 0), []);
  assert.equal(s.read(PLAN).match(/completed/g).length, 12);
  assert.equal(s.lines().length, 12);
  assert.deepEqual(fs.readdirSync(path.join(s.project, 'plans/r1')).filter((f) => f.includes('lock')), []);
});

test('a held lock is reported; an old lock of a dead process is taken over', async () => {
  const s = setup();
  const lock = 'plans/r1/.crew-lock';
  const old = new Date(Date.now() - 120_000);
  s.write(lock, String(process.pid));
  fs.utimesSync(path.join(s.project, lock), old, old);
  const held = await s.closing(1, ['--unproven', 'x'], { AGENT_CREW_LOCK_WAIT_MS: '300' });
  assert.equal(held.status, 2);
  assert.match(held.err, /could not lock .*crew-lock/);
  assert.equal(s.read(lock), String(process.pid));
  s.write(lock, String(spawnSync('true').pid));
  fs.utimesSync(path.join(s.project, lock), old, old);
  const taken = await s.closing(1, ['--unproven', 'x']);
  assert.equal(taken.status, 0, taken.err);
  assert.equal(s.read(lock), null);
});
