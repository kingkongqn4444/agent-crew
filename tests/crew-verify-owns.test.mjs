// What the fingerprint must notice (odd Owns entries, ignored folders), pipes, score rounds, and subfolder sessions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, tempDir } from './helpers/fixture.mjs';
import { readRunSheet } from '../monitor/run-sheet.mjs';

/** A git repo with a committed project at `sub` holding one unit, preflight already run. */
function setup({ owns = 'src/**', checks = ['true'], files = { 'src/a.js': '1' }, sub = '' } = {}) {
  const repo = tempDir(), project = path.join(repo, sub);
  const write = (f, text) => { fs.mkdirSync(path.dirname(path.join(project, f)), { recursive: true }); fs.writeFileSync(path.join(project, f), text); };
  write('plans/r/plan.md', `| # | Phase | Status | Agent | Owns |\n|---|---|---|---|---|\n| 1 | A | pending | crew-dev | ${owns} |\n`);
  write('plans/r/phase-01-a.md', `- Status: pending\n- Calls: 5\n${checks.map((c) => `- Check: \`${c}\`\n`).join('')}\n## Steps\n- [ ] one\n- [ ] two\n`);
  for (const [f, text] of Object.entries(files)) write(f, text);
  const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo });
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'i');
  const plan = path.join(project, 'plans', 'r', 'plan.md');
  const cli = (script, args = [], cwd = project) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), plan, ...args],
    { cwd, encoding: 'utf8', env: { ...process.env, HOME: repo, CLAUDE_PROJECT_DIR: '', AGENT_CREW_TMP: tempDir() } });
  const verify = (args = [], cwd) => cli('crew-verify.mjs', ['1', ...args], cwd);
  const close = (cwd) => cli('crew-close.mjs', ['1'], cwd);
  assert.equal(cli('crew-preflight.mjs').status, 0);
  return { repo, project, plan, write, git, cli, verify, close };
}

/** Verify passes, then an edit to `file` must stop the close. */
function assertNoticed(s, file) {
  const r = s.verify();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  s.write(file, 'edited');
  const c = s.close();
  assert.equal(c.status, 2, `edit of ${file} was not noticed`);
  assert.match(c.stderr, /changed after/);
}

test('a pipe cannot hide a failure; a pipe closed early is named', () => {
  const hidden = setup({ checks: ['false | tail -5'] }).verify();
  assert.equal(hidden.status, 1, hidden.stdout);
  const early = setup({ checks: ['seq 1 200000 | head -1'] }).verify();
  assert.equal(early.status, 1, early.stdout);
  assert.match(early.stdout, /exit 141.*a pipe closed early/);
});

test('Owns: spaces and commas in backticks, braces, and [id] folders are hashed', () => {
  for (const [owns, file] of [['`my art/a, b.txt`', 'my art/a, b.txt'], ['`my art`', 'my art/x'], ['lib/{a,b}.js', 'lib/b.js'],
    ['app/[id]/**', 'app/[id]/page.tsx'], ['app/[id]/*.tsx', 'app/[id]/page.tsx']]) {
    const s = setup({ owns, files: { [file]: '1' } });
    assert.ok(readRunSheet(s.plan).units[0].owns.length === 1, owns);
    assertNoticed(s, file);
  }
});

test('Owns: files in a folder git ignores are hashed, node_modules inside it is not', () => {
  for (const rule of ['gen/', 'gen/*']) {
    const s = setup({ owns: 'gen/**', files: { '.gitignore': `${rule}\n`, 'gen/art/a.png': '1', 'gen/node_modules/x.js': '1' } });
    assert.equal(s.verify().status, 0);
    s.write('gen/node_modules/x.js', '2');
    assert.equal(s.close().status, 0);
    assertNoticed(s, 'gen/art/a.png');
  }
});

test('Owns entry matching nothing now or in HEAD: exit 2 naming it; a deleting unit still closes', () => {
  const none = setup({ owns: 'src/**, lib/gone.js' }).verify();
  assert.equal(none.status, 2, none.stdout);
  assert.match(none.stderr, /lib\/gone\.js/);
  const s = setup();
  fs.rmSync(path.join(s.project, 'src/a.js'));
  assert.equal(s.verify().status, 0);
  assert.equal(s.close().status, 0);
});

test('subfolder project: the worktree root as --cwd is refused, a committed deletion in a worktree is not', () => {
  const s = setup({ sub: 'app' }), wt = `${s.repo}-wt`;
  s.git('worktree', 'add', '-q', wt, '-b', 'u1');
  const r = s.verify(['--cwd', wt]);
  assert.equal(r.status, 2, r.stdout);
  assert.match(r.stderr, /src\/\*\*/);
  fs.rmSync(path.join(wt, 'app/src/a.js'));
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'rm'], { cwd: wt });
  const d = s.verify(['--cwd', path.join(wt, 'app')]);
  assert.equal(d.status, 0, d.stderr);
  fs.rmSync(wt, { recursive: true, force: true });
});

test('a session in a subfolder of the project can preflight, verify and close', () => {
  const s = setup(), sub = path.join(s.project, 'src');
  for (const r of [s.cli('crew-preflight.mjs', [], sub), s.verify([], sub), s.close(sub)]) assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('score: only failed rounds since the last pass count; names may be non-English', () => {
  const s = setup({ checks: [] });
  const score = (v) => s.verify(['--score', v]);
  assert.deepEqual(['fit=2', 'fit=3', 'fit=4'].map((v) => score(v).status), [1, 1, 0]);
  assert.equal(score('độ rõ=5').status, 0);
  assert.deepEqual(['fit=1', 'fit=1', 'fit=1'].map((v) => score(v).status), [1, 1, 1]);
  const refused = score('fit=5');
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /3 /);
});
