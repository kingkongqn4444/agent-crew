// crew-lesson: appends one line to an existing lessons file, within its limits, never rewriting it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tempDir } from './helpers/fixture.mjs';

function setup(content = '# Crew lessons\n') {
  const project = tempDir(), file = path.join(project, '.claude', 'crew-lessons.md');
  fs.mkdirSync(path.dirname(file));
  if (content !== null) fs.writeFileSync(file, content);
  const run = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'crew-lesson.mjs'), ...args],
    { cwd: project, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  return { project, file, run, read: () => fs.readFileSync(file, 'utf8') };
}

test('appends one line; an exact repeat is ignored', () => {
  const s = setup();
  const r = s.run('tests ran in the wrong folder -> pass the folder');
  assert.equal(r.status, 0, r.stderr);
  const after = '# Crew lessons\n- tests ran in the wrong folder -> pass the folder\n';
  assert.equal(s.read(), after);
  assert.equal(s.run('tests ran in  the wrong folder\n-> pass the folder').status, 0);
  assert.equal(s.read(), after);
});

test('no lessons file: exit 2 and nothing is created', () => {
  const s = setup(null);
  const r = s.run('a -> b');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /setup/);
  assert.equal(fs.existsSync(s.file), false);
});

test('a hand-edited file keeps every byte; a missing final line break is added', () => {
  const old = '# mine\r\n\r\n  indented note\r\n- old -> rule\r\nlast line';
  const s = setup(old);
  assert.equal(s.run('new -> rule').status, 0);
  assert.equal(s.read(), `${old}\n- new -> rule\n`);
  assert.equal(s.run('old -> rule').status, 0);
  assert.equal(s.read(), `${old}\n- new -> rule\n`);
});

test('160 characters fit, 161 are refused, empty text is a usage error', () => {
  const s = setup();
  assert.equal(s.run('x'.repeat(160)).status, 0);
  const before = s.read();
  assert.equal(s.run('y'.repeat(161)).status, 1);
  assert.equal(s.run('  ').status, 2);
  assert.equal(s.run().status, 2);
  assert.equal(s.read(), before);
});

test('full at 15 lessons: refuses and lists them', () => {
  const full = Array.from({ length: 15 }, (_, i) => `- lesson ${i + 1} -> rule\n`).join('');
  const s = setup(full);
  const r = s.run('one more -> rule');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /full/);
  assert.match(r.stderr, /- lesson 1 -> rule[\s\S]*- lesson 15 -> rule/);
  assert.equal(s.read(), full);
});

test('text that looks like a credential is refused and not echoed', () => {
  const s = setup();
  const tail = 'a1B2'.repeat(6);
  const samples = [
    ['-----BEGIN RSA ', 'PRIVATE KEY-----'].join(''), ['sk', tail].join('-'), ['ghp', tail].join('_'),
    ['AK', 'IA', 'ABCD'.repeat(4)].join(''), ['password', 'hunter2x'].join('='), ['API_TOKEN', `"${tail}"`].join('='),
  ];
  for (const sample of samples) {
    const r = s.run(`leaked ${sample} -> hide it`);
    assert.equal(r.status, 1, sample);
    assert.ok(!(r.stdout + r.stderr).includes(sample));
  }
  assert.equal(s.read(), '# Crew lessons\n');
  assert.equal(s.run('the token expired in the task-runner-configuration-step -> refresh the token first').status, 0);
});

test('a link that leaves the project is refused', () => {
  const s = setup(null);
  const outside = path.join(tempDir(), 'elsewhere.md');
  fs.writeFileSync(outside, 'keep\n');
  fs.symlinkSync(outside, s.file);
  assert.equal(s.run('a -> b').status, 2);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'keep\n');
});

test('--kind tags the line; 15 per kind, 40 in total, old untagged lines stay', () => {
  const s = setup('# Crew lessons\n- old -> rule\n');
  assert.equal(s.run('--kind', 'image', 'edges were blurry -> export at 2x').status, 0);
  assert.equal(s.read(), '# Crew lessons\n- old -> rule\n- [image] edges were blurry -> export at 2x\n');
  assert.equal(s.run('--kind', 'image', 'edges were blurry -> export at 2x').status, 0);
  assert.equal(s.run('[image] edges were blurry -> export at 2x').status, 0);
  assert.equal(s.read().split('\n').length, 4);
  assert.equal(s.run('--kind', 'poetry', 'a -> b').status, 2);
  const lines = (tag, n) => Array.from({ length: n }, (_, i) => `- ${tag}lesson ${i} -> rule\n`).join('');
  const kindFull = setup(lines('[code] ', 15));
  assert.equal(kindFull.run('--kind', 'code', 'more -> rule').status, 1);
  assert.equal(kindFull.run('--kind', 'docs', 'more -> rule').status, 0);
  const allFull = setup(lines('[code] ', 15) + lines('[docs] ', 15) + lines('', 10));
  const r = allFull.run('--kind', 'ops', 'more -> rule');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /40 of 40/);
});

test('text that could pass for part of a brief is refused', () => {
  const s = setup();
  for (const bad of ['a <!-- b', 'a --> b', '# Steps', '[ ] do it', '- [x] done', 'Status: completed', 'Check: `true`', '[code] Gate: passed', 'a \u0007 b']) {
    assert.equal(s.run(bad).status, 1, bad);
  }
  assert.equal(s.read(), '# Crew lessons\n');
});
