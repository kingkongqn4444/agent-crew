// crew-verify (real exit codes, score rounds, fingerprint) and what crew-close accepts as proof.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ROOT, tempDir } from './helpers/fixture.mjs';
import { readRunSheet, sheetKey } from '../monitor/run-sheet.mjs';

const TMP = tempDir();

/** A project with one unit; `checks` become `- Check:` lines. Preflight has run unless `preflight: false`. */
function setup({ checks = [], owns = 'src/**', git = true, preflight = true, files = {} } = {}) {
  const project = fs.mkdtempSync(path.join(TMP, 'proj-')), dir = path.join(project, 'plans', 'r1');
  const write = (f, text) => { fs.mkdirSync(path.dirname(path.join(project, f)), { recursive: true }); fs.writeFileSync(path.join(project, f), text); };
  write('plans/r1/plan.md', `| # | Phase | Status | Agent | Owns |\n|---|---|---|---|---|\n| 1 | A | pending | crew-dev | ${owns} |\n`);
  write('plans/r1/phase-01-a.md', `- Status: pending\n- Calls: 5\n${checks.map((c) => `- Check: \`${c}\`\n`).join('')}\n## Steps\n- [ ] one\n- [ ] two\n`);
  write('src/a.js', 'one\n');
  for (const [f, text] of Object.entries(files)) write(f, text);
  if (git) spawnSync('git', ['init', '-q'], { cwd: project });
  const plan = path.join(dir, 'plan.md');
  const cli = (script, args, env = {}) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), plan, ...args],
    { cwd: project, encoding: 'utf8', env: { ...process.env, HOME: TMP, CLAUDE_PROJECT_DIR: '', AGENT_CREW_TMP: path.join(project, '.tmp'), ...env } });
  const verify = (args = [], env) => cli('crew-verify.mjs', ['1', ...args], env);
  const close = (args = []) => cli('crew-close.mjs', ['1', ...args]);
  const records = () => JSON.parse(fs.readFileSync(path.join(dir, 'verify.json'), 'utf8')).units['1'];
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  if (preflight) cli('crew-preflight.mjs', []);
  return { project, dir, plan, write, cli, verify, close, records, read };
}

test('pass: exit 0, real exit codes in verify.json, close writes the Gate line', () => {
  const s = setup({ checks: ['true', 'echo hi'] });
  const r = s.verify();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.trim().split('\n').length <= 12);
  const [rec] = s.records();
  assert.deepEqual([rec.kind, rec.ok, rec.cwd, rec.checks.map((c) => [c.cmd, c.exit])], ['checks', true, s.project, [['true', 0], ['echo hi', 0]]]);
  assert.match(rec.fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, 'verify.json'))).version, 1);
  const c = s.close(['--gate', 'reviewer: ok', '--steps', 'all']);
  assert.equal(c.status, 0, c.stderr);
  assert.match(s.read('phase-01-a.md'), /- Gate: true: exit 0; echo hi: exit 0; reviewer: ok\n/);
});

test('failure: exit 1 with the failing output and log path, and close refuses', () => {
  const s = setup({ checks: ['echo boom-detail; exit 3', 'true'] });
  const r = s.verify();
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /FAIL .*exit 3/);
  assert.match(r.stdout, /^ +boom-detail$/m);
  const log = r.stdout.match(/log (\S+)/)[1];
  assert.match(fs.readFileSync(log, 'utf8'), /boom-detail/);
  assert.deepEqual([s.records()[0].ok, s.records()[0].checks.map((c) => c.exit)], [false, [3, 0]]);
  const before = s.read('plan.md') + s.read('phase-01-a.md');
  const c = s.close();
  assert.equal(c.status, 2);
  assert.match(c.stderr, /failed/);
  assert.equal(s.read('plan.md') + s.read('phase-01-a.md'), before);
});

test('too slow: the whole process group is killed and the check fails', () => {
  const s = setup({ checks: ['sleep 30 & echo $! > child.pid; wait'] });
  const started = Date.now();
  const r = s.verify([], { AGENT_CREW_CHECK_TIMEOUT_MS: '500' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(Date.now() - started < 3000);
  assert.match(r.stdout, /exit 124.*time limit/);
  const pid = Number(fs.readFileSync(path.join(s.project, 'child.pid'), 'utf8'));
  spawnSync('sleep', ['0.2']);
  assert.throws(() => process.kill(pid, 0), /ESRCH/);
});

test('no command and no score: exit 2, nothing written; detected commands are used when there is no Check line', () => {
  const s = setup();
  const r = s.verify();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no check/i);
  assert.ok(!fs.existsSync(path.join(s.dir, 'verify.json')));
  s.write('Makefile', 'test:\n\t@true\nlint:\n\t@true\n');
  assert.equal(s.verify().status, 0);
  assert.deepEqual(s.records()[0].checks.map((c) => c.cmd), ['make lint', 'make test']);
});

test('outdated or missing preflight: refused, so a check cannot be swapped', () => {
  const s = setup({ checks: ['false'] });
  s.write('plans/r1/phase-01-a.md', s.read('phase-01-a.md').replace('`false`', '`true`'));
  const r = s.verify();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /preflight/);
  assert.equal(setup({ checks: ['true'], preflight: false }).verify().status, 2);
  assert.ok(!fs.existsSync(path.join(s.dir, 'verify.json')));
});

test('files changed after the check: close refuses; other files do not matter', () => {
  const s = setup({ checks: ['true'], files: { 'other.js': 'x' } });
  assert.equal(s.verify().status, 0);
  s.write('src/new.js', 'untracked');
  const c = s.close();
  assert.equal(c.status, 2);
  assert.match(c.stderr, /changed after/);
  assert.equal(s.verify().status, 0);
  s.write('other.js', 'y');
  assert.equal(s.close().status, 0);
});

test('fingerprint: glob and file entries count, a link leaving the root is not read', () => {
  const s = setup({ checks: ['true'], owns: 'app/*.ts, lib/x.js', files: { 'app/[id].ts': '1', 'lib/x.js': '1' } });
  const outside = path.join(TMP, `secret-${path.basename(s.project)}`);
  fs.writeFileSync(outside, '1');
  fs.symlinkSync(outside, path.join(s.project, 'app', 'link.ts'));
  const print = () => { assert.equal(s.verify().status, 0); return s.records().at(-1).fingerprint; };
  const first = print();
  fs.writeFileSync(outside, '2');
  s.write('src/a.js', 'not owned');
  assert.equal(print(), first);
  s.write('app/[id].ts', '2');
  const second = print();
  assert.notEqual(second, first);
  s.write('lib/x.js', '2');
  assert.notEqual(print(), second);
});

test('outside git the fingerprint is skipped and said; --cwd picks the folder that is checked', () => {
  const s = setup({ checks: ['pwd'], git: false });
  const r = s.verify();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /not a git/);
  assert.equal(s.records()[0].fingerprint, null);
  const other = tempDir();
  assert.equal(s.verify(['--cwd', other]).status, 0);
  assert.equal(s.records()[1].cwd, other);
  assert.equal(s.close().status, 0);
});

test('score: all >= 4 passes, the Gate line says the round, and it cannot replace Check lines', () => {
  const s = setup();
  assert.equal(s.verify(['--score', 'clarity=4, fit=3']).status, 1);
  assert.equal(s.close().status, 2);
  for (const bad of ['clarity=6', 'clarity', '']) assert.equal(s.verify(['--score', bad]).status, 2, bad);
  assert.equal(s.verify(['--score', 'clarity=4, fit=2']).status, 1);
  assert.equal(s.verify(['--score', 'clarity=4, fit=5']).status, 0);
  assert.deepEqual(s.records().at(-1), { ...s.records().at(-1), kind: 'score', ok: true, scores: { clarity: 4, fit: 5 }, checks: [] });
  assert.equal(s.close().status, 0);
  assert.match(s.read('phase-01-a.md'), /- Gate: scored clarity=4, fit=5 \(round 3\)\n/);
  assert.equal(setup({ checks: ['true'] }).verify(['--score', 'a=5']).status, 2);
});

test('--unproven closes without a Gate line; it needs a reason and no --gate', () => {
  const s = setup();
  for (const args of [[], ['--unproven', ' '], ['--unproven', 'why', '--gate', 'x'], ['--unproven', 'why', '--blocked', 'x']]) {
    assert.equal(s.close(args).status, 2, args.join(' '));
  }
  const r = s.close(['--unproven', 'docs only']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /unproven: docs only/);
  assert.match(s.read('plan.md'), /completed/);
  assert.doesNotMatch(s.read('phase-01-a.md'), /Gate:/);
});

test('plan reader: Check lines are listed and join the sheet key only when present', () => {
  const s = setup({ checks: ['npm test', 'make lint'] });
  const sheet = readRunSheet(s.plan);
  assert.deepEqual(sheet.units[0].checks, ['npm test', 'make lint']);
  const without = setup();
  const plain = readRunSheet(without.plan);
  const [u] = plain.units;
  assert.deepEqual(u.checks, []);
  const legacy = JSON.stringify([[u.n, u.name, u.agent, u.owns, u.depends, u.calls, u.steps.map((x) => x.text)]]);
  assert.equal(sheetKey(plain), createHash('sha256').update(legacy).digest('hex').slice(0, 16));
});

test('Check lines swapped after a pass: close refuses, even after a new preflight', () => {
  const s = setup({ checks: ['true'] });
  assert.equal(s.verify().status, 0);
  s.write('plans/r1/phase-01-a.md', s.read('phase-01-a.md').replace('`true`', '`echo other`'));
  s.cli('crew-preflight.mjs', []);
  const c = s.close();
  assert.equal(c.status, 2);
  assert.match(c.stderr, /Check lines changed/);
});

test('the record names the agent of the plan table', () => {
  const s = setup({ checks: ['true'] });
  assert.equal(s.verify().status, 0);
  assert.equal(s.records()[0].agent, 'crew-dev');
});

test('marketing, image and design without a Check line need a score, not the project commands', () => {
  for (const kind of ['marketing', 'image', 'design', 'docs']) {
    const s = setup({ files: { Makefile: 'test:\n\t@true\n' } });
    s.write('plans/r1/phase-01-a.md', s.read('phase-01-a.md').replace('- Calls: 5\n', `- Calls: 5\n- Kind: ${kind}\n`));
    s.cli('crew-preflight.mjs', []);
    const r = s.verify();
    assert.equal(r.status, kind === 'docs' ? 0 : 2, kind + r.stderr);
    if (kind !== 'docs') { assert.match(r.stderr, /--score/); assert.equal(s.verify(['--score', 'fit=5']).status, 0); }
  }
});
