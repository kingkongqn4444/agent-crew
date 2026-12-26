// Gate/Blocked count only in the metadata block; the close script changes nothing it was not asked to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir, ROOT } from './helpers/fixture.mjs';
import { readRunSheet } from '../monitor/run-sheet.mjs';

const HEAD = '| # | Phase | Status |\n|---|---|---|\n';
function make(unitText, plan = `${HEAD}| 1 | A | pending |\n`) {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'plan.md'), plan);
  fs.writeFileSync(path.join(dir, 'phase-01-a.md'), unitText);
  // A passing record as crew-verify writes it outside git.
  fs.writeFileSync(path.join(dir, 'verify.json'), JSON.stringify({ version: 1, units: { 1: [
    { at: '', kind: 'checks', ok: true, cwd: dir, fingerprint: null, checks: [{ cmd: 't', exit: 0, ms: 1 }] }] } }));
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  return {
    plan: () => read('plan.md'), unit: () => read('phase-01-a.md'), sheet: () => readRunSheet(path.join(dir, 'plan.md')).units,
    close: (...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'crew-close.mjs'), path.join(dir, 'plan.md'), '1', ...args],
      { encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } }),
  };
}

test('a Gate or Blocked line outside the metadata block is not evidence', () => {
  const text = '- Status: completed\n## Done criteria\n- Gate: npm test must exit 0\n- Blocked: example\n```\n- Gate: sample\n```\n';
  const [u] = make(text).sheet();
  assert.deepEqual([u.gate, u.blocked], [null, null]);
  assert.equal(make('- Gate: no status line\n').sheet()[0].gate, null);
  const [real] = make('## Overview\n- Priority: P1\n- Status: blocked\n- Blocked: no key\n- Owner: x\n').sheet();
  assert.deepEqual([real.gate, real.blocked], [null, 'no key']);
});

test('the phase table needs # and Status; an escaped pipe stays inside its cell', () => {
  const plan = `| # | Risk |\n|---|---|\n| 1 | fire |\n\n${HEAD}| 1 | A \\| B | pending |\n`;
  const [u] = make('- [ ] a\n', plan).sheet();
  assert.deepEqual([u.name, u.status], ['A | B', 'pending']);
});

test('close keeps an escaped pipe and changes only the status cell', () => {
  const m = make('- Status: pending\n- [ ] a\n', `${HEAD}| 1 | A \\| B | pending |\n`);
  assert.equal(m.close('--gate', 'ok').status, 0);
  assert.equal(m.plan(), `${HEAD}| 1 | A \\| B | completed |\n`);
});

test('close refuses an unknown status cell and writes nothing; an empty one is filled', () => {
  const plan = `${HEAD}| 1 | A | see notes |\n`;
  const bad = make('- [ ] a\n', plan);
  assert.equal(bad.close('--gate', 'ok').status, 2);
  assert.deepEqual([bad.plan(), bad.unit()], [plan, '- [ ] a\n']);
  const empty = make('- [ ] a\n', `${HEAD}| 1 | A |  |\n`);
  assert.equal(empty.close('--gate', 'ok').status, 0);
  assert.match(empty.plan(), /\| completed \|/);
});

test('close uses the unfenced Status line, its own block only, and the leading checkbox', () => {
  const head = '# T\n```\n- Status: sample\n```\n';
  const tail = '\n## Done criteria\n- Gate: npm test must exit 0\n## Steps\n';
  const m = make(`${head}- Status: pending\n- Gate: old${tail}- [x] show [ ] box\n- [ ] two [ ] three\n`);
  assert.equal(m.close('--gate', 'ok', '--steps', 'all').status, 0);
  assert.equal(m.unit(), `${head}- Status: completed\n- Gate: t: exit 0; ok${tail}- [x] show [ ] box\n- [x] two [ ] three\n`);
});

test('without a Status line, it goes after the heading, never above the frontmatter', () => {
  const front = '---\r\ntitle: x\r\n# comment\r\n---\r\n';
  const a = make(`${front}# T\r\n## Steps\r\n- [ ] a\r\n`);
  a.close('--gate', 'ok');
  assert.equal(a.unit(), `${front}# T\r\n- Status: completed\r\n- Gate: t: exit 0; ok\r\n## Steps\r\n- [ ] a\r\n`);
  const b = make('---\ntitle: x\n---\ntext\n');
  b.close('--gate', 'ok');
  assert.equal(b.unit(), '---\ntitle: x\n---\n- Status: completed\n- Gate: t: exit 0; ok\ntext\n');
});

test('kind of work: the Kind line, else the playbook named, else other', () => {
  const kind = (text) => make(text).sheet()[0].kind;
  assert.equal(kind('- Status: pending\n- Kind: Image\nPlaybook: /x/playbooks/game.md\n'), 'image');
  assert.equal(kind('- Status: pending\nPlaybook: `/x/playbooks/marketing.md`\n'), 'marketing');
  assert.equal(kind('- Status: pending\n- Kind: banana\n'), 'other');
  assert.equal(kind('- Status: pending\n'), 'other');
});
