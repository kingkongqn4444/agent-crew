// Run sheet parser (new, old, malformed) and preflight checks, one passing and one failing case each.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './helpers/fixture.mjs';
import { readRunSheet } from '../monitor/run-sheet.mjs';
import { checkRunSheet } from '../monitor/run-sheet-checks.mjs';

const HEAD = '| # | Phase | Status | Agent | Owns | Depends |\n|---|---|---|---|---|---|\n';
const unit = ({ calls = 30, steps = 2 } = {}) =>
  `# Unit\n- Status: pending\n- Owner: crew-dev\n${calls == null ? '' : `- Calls: ${calls}\n`}\n${'- [ ] do it\n'.repeat(steps)}`;

/** Write a run folder; rows are table lines, files maps unit number to phase file text (null = no file). */
function run(rows, files = {}, head = HEAD) {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'plan.md'), `# Plan\n\n${head}${rows.join('\n')}\n`);
  rows.forEach((_, i) => {
    const n = i + 1, text = n in files ? files[n] : unit();
    if (text != null) fs.writeFileSync(path.join(dir, `phase-0${n}-x.md`), text);
  });
  return path.join(dir, 'plan.md');
}
const row = (n, { status = 'pending', agent = 'crew-dev', owns = `src/u${n}/**`, depends = '-' } = {}) =>
  `| ${n} | Unit ${n} | ${status} | ${agent} | ${owns} | ${depends} |`;
const check = (rows, files) => checkRunSheet(readRunSheet(run(rows, files)), { knownAgents: new Set(['crew-dev', 'crew-check']) });
const codes = (list) => list.map((p) => p.code);

test('reads units with agent, owns, depends, calls, steps and gate', () => {
  const text = '- Status: completed\n- Calls: 12\n- Gate: npm test: exit 0\n\n```\n- [ ] in a fence\n```\n## Todo List\n- [x] one\n- [ ] two\n';
  const sheet = readRunSheet(run([row(1), row(2, { owns: '`a.js`, b/**', depends: '1' })], { 2: text }));
  assert.equal(sheet.units.length, 2);
  const u = sheet.units[1];
  assert.deepEqual([u.n, u.name, u.status, u.agent, u.owns, u.depends, u.calls, u.gate],
    [2, 'Unit 2', 'pending', 'crew-dev', ['a.js', 'b/**'], [1], 12, 'npm test: exit 0']);
  assert.deepEqual(u.steps, [{ text: 'one', done: true }, { text: 'two', done: false }]);
  assert.ok(sheet.mtimeMs > 0);
});

test('loads an old plan (Effort and Link columns), CRLF, with the agent taken from Owner', () => {
  const head = '| # | Phase | Status | Effort | Link |\n|---|---|---|---|---|\n';
  const file = run(['| 1 | Setup | completed | 1h | [p](phase-01-x.md) |'], {}, head);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));
  const [u] = readRunSheet(file).units;
  assert.deepEqual([u.status, u.agent, u.owns, u.depends, u.steps.length], ['completed', 'crew-dev', [], [], 2]);
});

test('malformed sheets load without throwing; a link outside the run folder is not read', () => {
  assert.deepEqual(readRunSheet(run([], {}, 'no table here\n')).units, []);
  const head = '| # | Phase | Status | Link |\n|---|---|---|---|\n';
  const [u] = readRunSheet(run(['| 1 | A | what | [x](../../etc/hosts) |'], { 1: null }, head)).units;
  assert.deepEqual([u.file, u.status, u.steps], [null, 'what', []]);
});

test('a clean sheet has no errors or warnings', () => {
  const r = check([row(1), row(2, { depends: '1' })]);
  assert.deepEqual([r.errors, r.warnings, r.waves], [[], [], { 1: 1, 2: 2 }]);
});

test('file, step, status, dependency and cycle errors', () => {
  assert.deepEqual(codes(check([row(1)], { 1: null }).errors), ['missing-file']);
  assert.deepEqual(codes(check([row(1)], { 1: unit({ steps: 0 }) }).errors), ['no-steps']);
  assert.deepEqual(codes(check([row(1, { status: 'done' })]).errors), ['bad-status']);
  assert.deepEqual(codes(check([row(1, { depends: '9' })]).errors), ['unknown-dependency']);
  assert.deepEqual(codes(check([row(1, { depends: '2' }), row(2, { depends: '1' })]).errors), ['cycle']);
});

test('step count outside 2..8 warns', () => {
  assert.deepEqual(codes(check([row(1)], { 1: unit({ steps: 9 }) }).warnings), ['step-count']);
});

test('calls: > 60 is an error, missing is a warning', () => {
  assert.deepEqual(codes(check([row(1)], { 1: unit({ calls: 60 }) }).errors), []);
  assert.deepEqual(codes(check([row(1)], { 1: unit({ calls: 61 }) }).errors), ['calls-high']);
  assert.deepEqual(codes(check([row(1)], { 1: unit({ calls: null }) }).warnings), ['calls-missing']);
});

test('parallel units owning the same path or a parent are errors naming both units and the path', () => {
  for (const [a, b] of [['src/a.js', 'src/a.js'], ['src/**', 'src/api/x.ts'], ['src/', 'src/api/*.ts'], ['src/*.ts', 'src/a.ts']]) {
    const [e] = check([row(1, { owns: a }), row(2, { owns: b })]).errors;
    assert.equal(e?.code, 'overlap', `${a} vs ${b}`);
    assert.deepEqual(e.units, [1, 2]);
    assert.match(e.message, /U1 and U2/);
  }
  assert.deepEqual(check([row(1, { owns: 'src/a' }), row(2, { owns: 'src/ab' })]).errors, []);
  assert.deepEqual(check([row(1, { owns: 'src/**' }), row(2, { owns: 'src/**', depends: '1' })]).errors, []);
  const chain = check([row(1, { owns: 'x' }), row(2, { depends: '1' }), row(3, { owns: 'x', depends: '2' })]);
  assert.deepEqual(chain.errors, []);
});

test('globs that share a prefix but may not collide are a warning', () => {
  for (const [a, b] of [['src/*.ts', 'src/a.css'], ['src/*.ts', 'src/*.css']]) {
    const r = check([row(1, { owns: a }), row(2, { owns: b })]);
    assert.deepEqual([codes(r.errors), codes(r.warnings)], [[], ['maybe-overlap']], `${a} vs ${b}`);
  }
});

test('more than 4 units in one wave is an error', () => {
  assert.deepEqual(check([1, 2, 3, 4].map((n) => row(n))).errors, []);
  assert.deepEqual(codes(check([1, 2, 3, 4, 5].map((n) => row(n))).errors), ['wave-too-large']);
});

test('code units need Owns; crew-check is exempt; unknown agents warn', () => {
  assert.deepEqual(codes(check([row(1, { owns: '-' })]).errors), ['no-owns']);
  assert.deepEqual(check([row(1, { owns: '-', agent: 'crew:crew-check' })]).errors, []);
  assert.deepEqual(codes(check([row(1, { agent: 'nobody' })]).warnings), ['unknown-agent']);
});

test('a wrong Kind value is a warning that lists the kinds; none, or a valid one, is not', () => {
  const warned = (line) => check([row(1)], { 1: unit().replace('- Owner: crew-dev\n', `- Owner: crew-dev\n${line}`) }).warnings.filter((w) => w.code === 'bad-kind');
  assert.match(warned('- Kind: frontend\n')[0].message, /U1: .*frontend.*code, test, docs, design, image, game, marketing, ops/);
  for (const line of ['', '- Kind: Code\n', '- Kind: other\n']) assert.deepEqual(warned(line), [], line);
});
