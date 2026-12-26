// Playbooks have a fixed shape and stay short; the go skill and agents point to the real gate and load no playbook by default.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers/fixture.mjs';

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const lineCount = (text) => text.replace(/\n$/, '').split('\n').length;
const LIMITS = { brief: 40, code: 20, image: 40, game: 40, marketing: 40 };
const AGENTS = ['crew-arch', 'crew-art', 'crew-check', 'crew-dev', 'crew-run'];
const section = (text, title) => text.split(/^## /m).find((s) => s.startsWith(title)) || '';

test('there are exactly the five playbooks', () => {
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'skills/go/playbooks')).sort(), Object.keys(LIMITS).map((n) => `${n}.md`).sort());
});

for (const [name, limit] of Object.entries(LIMITS)) {
  test(`${name} playbook: within ${limit} lines, all parts, a scorable rubric`, () => {
    const text = read(`skills/go/playbooks/${name}.md`);
    assert.ok(lineCount(text) <= limit, `${lineCount(text)} lines`);
    for (const part of ['When', 'Ask', 'Steps', 'Rubric', 'Stop']) assert.ok(section(text, part).split('\n').filter(Boolean).length > 1, part);
    const rows = section(text, 'Rubric').split('\n').filter((l) => l.startsWith('- '));
    assert.ok(rows.length >= 3 && rows.length <= 4, `${rows.length} criteria`);
    // Names must be accepted by crew-verify --score.
    for (const row of rows) assert.match(row, /^- [a-z][a-z -]*: 2 = .+ 4 = .+/);
  });
}

test('the go skill names the playbooks in one line and imports none', () => {
  const skill = read('skills/go/SKILL.md');
  const lines = skill.split('\n').filter((l) => l.includes('playbooks/'));
  assert.equal(lines.length, 1);
  for (const name of Object.keys(LIMITS)) assert.ok(lines[0].includes(`\`${name}\``), name);
  assert.match(lines[0], /\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/go\/playbooks\//);
  assert.doesNotMatch(skill, /@\S*playbooks/);
  for (const agent of AGENTS) assert.doesNotMatch(read(`agents/${agent}.md`), /playbook/i, agent);
});

test('the go skill gates with crew-verify and crew-close, scores untestable work, keeps lessons and numbers', () => {
  const skill = read('skills/go/SKILL.md');
  assert.ok(lineCount(skill) <= 77);
  for (const s of ['crew-verify.mjs', 'crew-close.mjs', 'crew-lesson.mjs', 'crew-stats.mjs']) {
    assert.ok(skill.includes(`\${CLAUDE_PLUGIN_ROOT}/scripts/${s}`), s);
  }
  for (const s of ['- Check: `', '--score "', '--unproven "', '3 rounds']) assert.ok(skill.includes(s), s);
  assert.doesNotMatch(skill, /--gate "<commands/);
});

test('no agent may publish or read secrets on the say-so of a brief', () => {
  for (const agent of AGENTS) {
    const body = read(`agents/${agent}.md`);
    assert.doesNotMatch(body, /unless the brief explicitly says so/, agent);
    assert.match(body, /^- Never deploy, publish, push, .*main session/m, agent);
  }
});

test('crew-check answers a rubric with a score line crew-verify can record', () => {
  assert.match(read('agents/crew-check.md'), /`Score: name=1\.\.5, name=1\.\.5`/);
});
