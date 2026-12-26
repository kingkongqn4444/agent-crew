// crew-stats: first-check passes, repeat checks, re-read tokens per passed unit, and what is not counted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tempDir, dashed, writeAgent, userText, finalText } from './helpers/fixture.mjs';

const rec = (ok, kind = 'checks') => ({ at: '2026-01-01T00:00:00Z', kind, ok, checks: [] });

/** A project with its own HOME. `plans`: { name: { units: [status...], records: { n: [...] } } }. */
function setup(plans) {
  const home = tempDir(), project = tempDir();
  for (const [name, { units = [], records }] of Object.entries(plans)) {
    const dir = path.join(project, 'plans', name);
    fs.mkdirSync(dir, { recursive: true });
    const rows = units.map((status, i) => `| ${i + 1} | U${i + 1} | ${status} |`).join('\n');
    fs.writeFileSync(path.join(dir, 'plan.md'), `| # | Phase | Status |\n|---|---|---|\n${rows}\n`);
    if (records) fs.writeFileSync(path.join(dir, 'verify.json'), JSON.stringify({ version: 1, units: records }));
  }
  const projectDir = path.join(home, '.claude', 'projects', dashed(project));
  const planFile = (name) => path.join(project, 'plans', name, 'plan.md');
  /** An agent whose transcript re-reads `ctx` tokens; linked to a unit unless `plan` is null. */
  const agent = (id, plan, unit, ctx) => writeAgent(projectDir, 's1', id, { agentType: 'crew-dev' },
    [userText(plan ? `Run: ${planFile(plan)} U${unit}\nDo it.` : 'Do it.', 5), finalText('done', 4, ctx)], 60 * 24 * 40);
  const run = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'crew-stats.mjs'), ...args],
    { cwd: project, encoding: 'utf8', env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: '' } });
  return { project, planFile, agent, run };
}

const lines = (r) => r.stdout.trim().split('\n');

test('first-try pass, one retry and never passed give counted numbers', () => {
  const s = setup({
    a: { units: ['completed', 'completed'], records: { 1: [rec(true)], 2: [rec(false), rec(true)] } },
    b: { units: ['blocked'], records: { 1: [rec(false, 'score'), rec(false, 'score')] } },
  });
  s.agent('x1', 'a', 1, 1_000_000);
  s.agent('x2', 'a', 2, 2_000_000);
  s.agent('x3', 'b', 1, 3_000_000);
  s.agent('x4', null, 0, 9_000_000);
  const r = s.run();
  assert.equal(r.status, 0, r.stderr);
  assert.ok(lines(r).length <= 5, r.stdout);
  assert.match(r.stdout, /passed on the first check: 1 of 3 units/);
  assert.match(r.stdout, /repeat checks: 1 failed before a pass, over 2 passed units; 1 unit never passed/);
  assert.match(r.stdout, /tokens re-read per passed unit: 1\.5M \(3\.0M by 2 linked agents \/ 2 passed units\)/);
  assert.match(r.stdout, /1 agent without a Run: line/);
});

test('a plan argument counts that plan only', () => {
  const s = setup({
    a: { units: ['completed'], records: { 1: [rec(true)] } },
    b: { units: ['completed'], records: { 1: [rec(false)] } },
  });
  s.agent('x1', 'a', 1, 500_000);
  s.agent('x2', 'b', 1, 900_000);
  const r = s.run(s.planFile('a'));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /passed on the first check: 1 of 1 unit\b/);
  assert.match(r.stdout, /500\.0K \(500\.0K by 1 linked agent \/ 1 passed unit\)/);
});

test('completed units without a record are not counted, never passed', () => {
  const s = setup({
    a: { units: ['completed', 'completed', 'pending'], records: { 1: [rec(true)] } },
    old: { units: ['completed'] },
  });
  const r = s.run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /passed on the first check: 1 of 1 unit\b/);
  assert.match(r.stdout, /not counted: 2 completed units with no check record/);
  assert.match(r.stdout, /tokens re-read per passed unit: no data \(0 linked agents, 1 passed unit\)/);
});

test('nothing recorded: no data, not a guess', () => {
  const r = setup({ a: { units: ['pending'] } }).run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /passed on the first check: no data \(0 units with a check record\)/);
  assert.match(r.stdout, /repeat checks: no data/);
  assert.match(r.stdout, /tokens re-read per passed unit: no data/);
});

test('a damaged verify.json is an error, not silently dropped', () => {
  const s = setup({ a: { units: ['completed'] } });
  fs.writeFileSync(path.join(s.project, 'plans', 'a', 'verify.json'), '{oops');
  const r = s.run();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /crew-stats: .*verify\.json/);
});

test('the latest record judges a unit: a pass followed by a fail is not passed', () => {
  const s = setup({ a: { units: ['completed'], records: { 1: [rec(true), rec(false)] } } });
  s.agent('x1', 'a', 1, 500_000);
  s.agent('x2', null, 0, 500_000);
  const r = s.run(s.planFile('a'));
  assert.match(r.stdout, /passed on the first check: 0 of 1 unit\b/);
  assert.match(r.stdout, /over 0 passed units; 0 units never passed; 1 failing after a pass/);
  assert.doesNotMatch(r.stdout, /without a Run: line/);
});
