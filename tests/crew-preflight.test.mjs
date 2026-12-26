// crew-preflight (report, preflight.json, estimates) and crew-close (evidence rule, minimal edits), with a fake HOME.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tempDir, dashed, writeAgent, toolCall, finalText } from './helpers/fixture.mjs';
import { readRunSheet, sheetKey } from '../monitor/run-sheet.mjs';

const TMP = tempDir();

/** A fake HOME plus a project holding one run folder whose table has extra columns. */
function setup({ owns2 = 'src/b/**' } = {}) {
  const home = fs.mkdtempSync(path.join(TMP, 'home-')), project = fs.mkdtempSync(path.join(TMP, 'proj-'));
  const dir = path.join(project, 'plans', 'r1');
  fs.mkdirSync(dir, { recursive: true });
  const plan = path.join(dir, 'plan.md');
  fs.writeFileSync(plan, [
    '---', 'status: in-progress', '---', '# Plan', '',
    '| # | Phase | Status | Agent | Owns | Depends | Effort | Link |', '|---|---|---|---|---|---|---|---|',
    '| 1 | Order API | pending   | crew-dev | src/a/** | - | ~15m | [p](phase-01-a.md) |',
    `| 2 | Checkout | pending   | crew-dev | ${owns2} | - | ~15m | [p](phase-02-b.md) |`, '', 'Trailing text.', '',
  ].join('\r\n'));
  for (const f of ['phase-01-a.md', 'phase-02-b.md']) {
    fs.writeFileSync(path.join(dir, f), '# U\n\n## Overview\n- Status: pending\n- Owner: crew-dev\n- Calls: 20\n\n## Todo List\n- [ ] one\n- [ ] two\n- [ ] three\n');
  }
  const cli = (script, ...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), ...args],
    { cwd: project, env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: '' }, encoding: 'utf8' });
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  /** Real proof for unit `n`: preflight, then crew-verify running a check that passes. */
  const prove = (n) => {
    fs.writeFileSync(path.join(project, 'Makefile'), 'test:\n\t@true\n');
    for (const [script, ...args] of [['crew-preflight.mjs'], ['crew-verify.mjs', n]]) {
      const r = cli(script, plan, ...args);
      assert.equal(r.status, 0, r.stdout + r.stderr);
    }
  };
  return { home, project, dir, plan, cli, read, prove };
}

/** `count` finished agents in one project: the i-th makes i tool calls then answers, 20 000 tokens per turn. */
function history(home, cwd, count) {
  const proj = path.join(home, '.claude', 'projects', dashed(cwd));
  for (let i = 1; i <= count; i++) {
    const calls = Array.from({ length: i }, (_, k) => toolCall(`t${k}`, 'Read', { file_path: 'x' }, 30));
    writeAgent(proj, 'S1', `a${i}`, { agentType: 'crew:crew-dev' }, [...calls, finalText('done', 29)], 29);
  }
}

test('clean sheet: exit 0, short report, "no data", preflight.json carries the sheet key', () => {
  const s = setup();
  const r = s.cli('crew-preflight.mjs', s.plan);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^preflight: OK/);
  assert.match(r.stdout, /crew-dev: no data/);
  assert.ok(r.stdout.trim().split('\n').length <= 15);
  const json = JSON.parse(s.read('preflight.json'));
  assert.equal(json.ok, true);
  assert.equal(json.sheetKey, sheetKey(readRunSheet(s.plan)));
  assert.deepEqual(json.units.map((u) => [u.n, u.wave, u.steps, u.estimate]), [[1, 1, 3, null], [2, 1, 3, null]]);
});

test('overlapping parallel units: exit 1, names both units and the path', () => {
  const s = setup({ owns2: 'src/a/x.js' });
  const r = s.cli('crew-preflight.mjs', s.plan);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /U1 and U2 .*src\/a/);
  assert.equal(JSON.parse(s.read('preflight.json')).ok, false);
});

test('estimate is a median with n and scope: this project from 5 agents, else all projects', () => {
  const s = setup();
  history(s.home, '/work/other', 5);
  history(s.home, s.project, 2);
  assert.match(s.cli('crew-preflight.mjs', s.plan).stdout, /crew-dev: ~\d+K re-read, ~\d+ calls \(estimate, n=7, all projects\)/);
  history(s.home, s.project, 5);
  assert.match(s.cli('crew-preflight.mjs', s.plan).stdout, /~80K re-read, ~3 calls \(estimate, n=5, this project\)/);
  assert.deepEqual(JSON.parse(s.read('preflight.json')).units[0].estimate, { readTokens: 80_000, toolCalls: 3, n: 5, scope: 'this project' });
});

test('a plan outside the project is rejected and nothing is written', () => {
  const s = setup(), other = setup();
  for (const [script, ...rest] of [['crew-preflight.mjs'], ['crew-close.mjs', '1', '--gate', 'x']]) {
    const r = s.cli(script, other.plan, ...rest);
    assert.equal(r.status, 2, script);
    assert.match(r.stderr, /outside the project/);
  }
  assert.ok(!fs.existsSync(path.join(other.dir, 'preflight.json')));
  assert.match(other.read('plan.md'), /pending {3}\|/);
});

test('close changes only the row status, status line, gate line and named steps', () => {
  const s = setup(), plan = s.read('plan.md'), unit = s.read('phase-01-a.md');
  s.prove('1');
  const r = s.cli('crew-close.mjs', s.plan, '1', '--steps', '1,3');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(s.read('plan.md'), plan.replace('| pending   |', '| completed   |'));
  assert.equal(s.read('phase-01-a.md'), unit
    .replace('- Status: pending', '- Status: completed\n- Gate: make test: exit 0')
    .replace('[ ] one', '[x] one').replace('[ ] three', '[x] three'));
  assert.equal(s.read('phase-02-b.md'), unit);
  assert.deepEqual(fs.readdirSync(s.dir).sort(), ['phase-01-a.md', 'phase-02-b.md', 'plan.md', 'preflight.json', 'verify.json']);
});

test('blocked records the reason; a later pass replaces it with the gate and --steps all', () => {
  const s = setup(), unit = s.read('phase-01-a.md');
  assert.equal(s.cli('crew-close.mjs', s.plan, '1', '--blocked', 'API down').status, 0);
  assert.equal(s.read('phase-01-a.md'), unit.replace('- Status: pending', '- Status: blocked\n- Blocked: API down'));
  assert.match(s.read('plan.md'), /Order API \| blocked {3}\|/);
  s.prove('1');
  assert.equal(s.cli('crew-close.mjs', s.plan, '1', '--gate', 'ok', '--steps', 'all').status, 0);
  assert.equal(s.read('phase-01-a.md'), unit.replace('- Status: pending', '- Status: completed\n- Gate: make test: exit 0; ok').replace(/\[ \]/g, '[x]'));
});

test('close refuses completed without proof, unknown units and unknown steps, writing nothing', () => {
  const s = setup(), before = s.read('plan.md') + s.read('phase-01-a.md');
  for (const args of [['1'], ['1', '--gate', '  '], ['9', '--gate', 'x'], ['1', '--gate', 'x', '--steps', '4'], ['1', '--gate', 'x', '--oops']]) {
    const r = s.cli('crew-close.mjs', s.plan, ...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.ok(r.stderr.trim());
  }
  assert.equal(s.read('plan.md') + s.read('phase-01-a.md'), before);
});

test('sheet key: closing a unit keeps it, changing the plan does not', () => {
  const s = setup();
  const key = () => sheetKey(readRunSheet(s.plan));
  const before = key();
  s.prove('1');
  assert.equal(s.cli('crew-close.mjs', s.plan, '1', '--steps', 'all').status, 0);
  assert.equal(key(), before);
  fs.writeFileSync(s.plan, s.read('plan.md').replace('src/b/**', 'src/c/**'));
  assert.notEqual(key(), before);
});

test('a Check bullet that cannot be read is an ERROR naming the line; fenced ones are not', () => {
  const bad = ['- Check: npm test', '  - Check: `a`', '* Check: `a`', '- Check: ``a``', '- Check: \\`a\\`', '- Check: `a` `b`', '- check: `a`', '- **Check:** `a`'];
  for (const line of bad) {
    const s = setup();
    fs.appendFileSync(path.join(s.dir, 'phase-01-a.md'), `\n## Notes\n${line}\n`);
    const r = s.cli('crew-preflight.mjs', s.plan);
    assert.equal(r.status, 1, line);
    assert.match(r.stdout, /ERROR U1: phase-01-a\.md line 14/, line);
  }
  const s = setup();
  fs.appendFileSync(path.join(s.dir, 'phase-01-a.md'), '\n```\n- Check: npm test\n```\n- [ ] Check: the box\n- Check: `grep "a\\.b" x`\n');
  assert.equal(s.cli('crew-preflight.mjs', s.plan).status, 0);
});
