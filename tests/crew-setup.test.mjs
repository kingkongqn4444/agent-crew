// /crew:setup: preview first, write only the chosen items, never change the user's files, no secrets in the output.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir, ROOT } from './helpers/fixture.mjs';
import { detect } from '../scripts/crew-detect.mjs';

/** A temp project holding `files` (path: text or JSON object); a trailing slash makes a folder. */
function project(files = {}) {
  const dir = tempDir();
  for (const [name, body] of Object.entries(files)) {
    const p = path.join(dir, name);
    fs.mkdirSync(name.endsWith('/') ? p : path.dirname(p), { recursive: true });
    if (!name.endsWith('/')) fs.writeFileSync(p, typeof body === 'string' ? body : JSON.stringify(body));
  }
  return dir;
}

const run = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts/crew-setup.mjs'), ...args], { encoding: 'utf8' });
const setup = (dir) => run(dir, '--write', 'context');
const packPath = (dir) => path.join(dir, '.claude/crew-context.md');
const read = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');
const pack = (dir) => read(dir, '.claude/crew-context.md');
const ALL = 'context,claude-md,lessons', LESSONS = '.claude/crew-lessons.md';

/** Every file under `dir` (links as their target), to prove what changed. */
function snapshot(dir, rel = '', out = {}) {
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const name = path.join(rel, e.name), p = path.join(dir, name);
    if (e.isSymbolicLink()) out[name] = `-> ${fs.readlinkSync(p)}`;
    else if (e.isDirectory()) { out[`${name}/`] = ''; snapshot(dir, name, out); }
    else out[name] = fs.readFileSync(p, 'base64');
  }
  return out;
}

test('hash rule: first write makes a hashed pack, an unchanged rerun leaves it identical', () => {
  const dir = project({ 'package.json': { scripts: { test: 'x' } } });
  assert.match(run(dir).stdout, /`npm run test`/);
  assert.equal(setup(dir).status, 0);
  const written = pack(dir);
  assert.match(written, /^<!-- crew-context sha256:[0-9a-f]{64} -->\n# Crew context\n/);
  assert.match(setup(dir).stdout, /context .*: already there/);
  assert.equal(pack(dir), written);
});

test('hash rule: an unedited pack follows the project', () => {
  const dir = project({ 'go.mod': '' });
  setup(dir);
  fs.writeFileSync(path.join(dir, 'Cargo.toml'), '');
  assert.match(run(dir).stdout, /context .*: add/);
  setup(dir);
  assert.match(pack(dir), /Stack: Rust, Go/);
});

test('hash rule: an edited pack, or one with no hash line, stays byte-identical and the fresh detection is printed', () => {
  const dir = project({ 'go.mod': '' });
  setup(dir);
  for (const mine of [`${pack(dir)}- Use tabs.\n`, pack(dir).replace('Go', 'Golang'), '# my notes\r\n', '']) {
    fs.writeFileSync(packPath(dir), mine);
    const r = setup(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /context .*: skipped:/);
    assert.match(r.stdout, /Stack: Go/);
    assert.equal(pack(dir), mine);
  }
});

test('secrets: .env and tokens inside script bodies, Makefile recipes or values never reach the output', () => {
  const token = 'sk-SECRET123';
  const dir = project({
    '.env': `API_KEY=${token}\n`,
    'package.json': { packageManager: token, scripts: { test: `TOKEN=${token} jest`, build: `deploy ${token}` }, workspaces: [`a ${token}`], config: { token } },
    'package-lock.json': token, Makefile: `TOKEN=${token}\nlint:\n\tcurl ${token}\n`, 'pyproject.toml': `[tool.x]\nkey = "${token}"\n`,
  });
  const preview = run(dir), r = run(dir, '--write', ALL);
  assert.equal(r.status, 0, r.stderr);
  assert.match(pack(dir), /npm run build/);
  assert.doesNotMatch(preview.stdout + r.stdout + r.stderr + pack(dir), /SECRET123/);
});

test('symlinks that leave the project are neither read nor written through', () => {
  const outside = project({ 'package.json': { scripts: { test: 'x' } }, 'notes.md': 'keep' });
  const dir = project({ '.claude/': '' });
  fs.symlinkSync(path.join(outside, 'package.json'), path.join(dir, 'package.json'));
  fs.symlinkSync(outside, path.join(dir, 'linked'));
  assert.deepEqual([detect(dir).stack, detect(dir).folders], [[], []]);
  fs.symlinkSync(path.join(outside, 'new.md'), packPath(dir));
  assert.match(setup(dir).stdout, /skipped:/);
  assert.equal(fs.existsSync(path.join(outside, 'new.md')), false);
  const before = snapshot(outside);
  const linkedDir = project();
  fs.symlinkSync(outside, path.join(linkedDir, '.claude'));
  const r = run(linkedDir, '--write', ALL);
  for (const item of ['context', 'claude-md', 'lessons']) assert.match(r.stdout, new RegExp(`${item} .*: skipped:`));
  const files = project({ '.claude/': '' });
  fs.symlinkSync(path.join(outside, 'claude.md'), path.join(files, 'CLAUDE.md'));
  fs.symlinkSync(path.join(outside, 'lessons.md'), path.join(files, LESSONS));
  assert.equal(run(files, '--write', ALL).status, 0);
  assert.deepEqual(snapshot(outside), before);
});

test('preview on an empty project: three items to add with their text, both off switches, nothing written', () => {
  const dir = project();
  const r = run(dir);
  assert.equal(r.status, 0, r.stderr);
  for (const item of ['context', 'claude-md', 'lessons']) assert.match(r.stdout, new RegExp(`^- ${item} .*: add$`, 'm'));
  assert.match(r.stdout, /@\.claude\/crew-context\.md\n\n## My rules/);
  assert.match(r.stdout, /# Crew lessons/);
  for (const off of [/CREW_LAUNCH_GUARD=off/, /CREW_SAFETY_GUARD=off/]) assert.match(r.stdout, off);
  assert.doesNotMatch(r.stdout, /git's local exclude/);
  assert.deepEqual(snapshot(dir), {});
});

test('write adds only the named items; claude-md brings context with it', () => {
  const one = project();
  run(one, '--write', 'lessons');
  assert.deepEqual(Object.keys(snapshot(one)).sort(), ['.claude/', LESSONS]);
  const two = project();
  assert.equal(run(two, '--write', 'claude-md').status, 0);
  assert.deepEqual(Object.keys(snapshot(two)).sort(), ['.claude/', '.claude/crew-context.md', 'CLAUDE.md']);
  const md = read(two, 'CLAUDE.md');
  assert.ok(md.startsWith(`# ${path.basename(two)}\n`));
  assert.match(md, /^@\.claude\/crew-context\.md$/m);
  assert.ok(md.trimEnd().split('\n').length <= 8);
});

test('a project with everything: all already there or skipped, every file byte-for-byte the same', () => {
  const dir = project({ 'CLAUDE.md': 'mine\r\n', '.claude/crew-context.md': 'my pack', [LESSONS]: 'my lesson', 'go.mod': '' });
  const before = snapshot(dir);
  const preview = run(dir).stdout;
  for (const item of ['claude-md', 'lessons']) assert.match(preview, new RegExp(`${item} .*: already there`));
  const r = run(dir, '--write', ALL);
  assert.deepEqual([r.status, /: (added|updated)/.test(r.stdout)], [0, false], r.stderr);
  assert.deepEqual(snapshot(dir), before);
});

test('AGENTS.md or .claude/CLAUDE.md alone: no new CLAUDE.md', () => {
  for (const name of ['AGENTS.md', '.claude/CLAUDE.md']) {
    const dir = project({ [name]: 'rules' });
    assert.match(run(dir).stdout, /claude-md .*: (skipped: .*AGENTS\.md|already there)/);
    assert.equal(run(dir, '--write', ALL).status, 0);
    assert.equal(fs.existsSync(path.join(dir, 'CLAUDE.md')), false);
    assert.equal(read(dir, name), 'rules');
  }
});

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const excludeFile = (dir) => path.resolve(dir, git(dir, 'rev-parse', '--git-path', 'info/exclude'));
const status = (dir) => git(dir, 'status', '--porcelain', '-uall');

test('git: lessons adds one line to the local exclude file, once, and .gitignore stays as it was', () => {
  const dir = project({ '.gitignore': 'dist\n' });
  git(dir, 'init', '-q');
  fs.writeFileSync(excludeFile(dir), 'mine');
  assert.match(run(dir).stdout, /git's local exclude/);
  assert.equal(fs.readFileSync(excludeFile(dir), 'utf8'), 'mine');
  run(dir, '--write', 'lessons');
  run(dir, '--write', ALL);
  assert.equal(fs.readFileSync(excludeFile(dir), 'utf8'), `mine\n${LESSONS}\n`);
  assert.equal(read(dir, '.gitignore'), 'dist\n');
  assert.doesNotMatch(status(dir), /crew-lessons/);
});

test('git: a worktree and a subfolder of a repository both keep lessons out of git status', () => {
  const main = project({ 'sub/a.txt': 'a' });
  for (const args of [['init', '-q'], ['add', '.'], ['commit', '-qm', 'a']]) git(main, ...args);
  const tree = path.join(tempDir(), 'tree');
  git(main, 'worktree', 'add', '-q', tree);
  for (const dir of [tree, path.join(main, 'sub')]) {
    assert.equal(run(dir, '--write', 'lessons').status, 0);
    assert.doesNotMatch(status(dir), /crew-lessons/);
  }
  assert.equal(fs.readFileSync(excludeFile(main), 'utf8').split('\n').filter((l) => l.endsWith(LESSONS)).length, 2);
});

test('a missing folder, an unknown item or an empty list exits 1 and writes nothing', () => {
  const dir = project();
  assert.match(run(path.join(dir, 'nope')).stderr, /not a folder/);
  for (const args of [['--write', 'context,nope'], ['--write'], ['--yes']]) assert.equal(run(dir, ...args).status, 1);
  assert.deepEqual(snapshot(dir), {});
});

test('the setup command previews, asks one question, writes only after a yes and is at most 8 lines', () => {
  const md = read(ROOT, 'commands/setup.md');
  assert.match(md, /^---\ndescription: .{20,}\n---\n/);
  assert.match(md, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/crew-setup\.mjs" "\$PWD"/);
  assert.match(md, /do not explore/i);
  assert.match(md, /add all, choose, or nothing\?/i);
  assert.match(md, /after a yes.*--write/i);
  assert.ok(md.trimEnd().split('\n').length <= 8);
});

test('lessons in the preview means learning on, and says where it is saved', () => {
  const r = run(project());
  assert.match(r.stdout, /Learning is on.*\.claude\/crew-lessons\.md and \.claude\/crew-history\.jsonl on this machine only/);
  assert.doesNotMatch(r.stdout, /What crew learned here/);
});

test('run again: shows what crew learned and which stack lines changed, writing nothing', () => {
  const dir = project({ 'go.mod': '' });
  run(dir, '--write', ALL);
  fs.writeFileSync(packPath(dir), `${pack(dir)}- Use tabs.\n`);
  fs.writeFileSync(path.join(dir, 'Cargo.toml'), '');
  const before = snapshot(dir);
  const out = run(dir).stdout;
  assert.match(out, /What crew learned here:\n- not enough data yet \(0 of 5\)/);
  assert.match(out, /- Stack: Go -> - Stack: Rust, Go/);
  assert.doesNotMatch(out, /Lint: .* -> /);
  assert.deepEqual(snapshot(dir), before);
});

test('the setup command records each answer under Project rules in the agreed format', () => {
  const md = read(ROOT, 'commands/setup.md');
  for (const part of ['What crew learned here', 'yes or no', '## Project rules', '- Routing: <kind> -> <agent>', '- Routing: <kind> stays <agent>', '- No rule for', '- Keep lesson:', '- Keep lessons: <kind>']) {
    assert.ok(md.includes(part), part);
  }
});

test('the setup text says open task briefs under plans/ carry lessons', () => {
  const dir = project({});
  assert.match(run(dir).stdout, /copied into the briefs of open tasks under plans\//);
  run(dir, '--write', 'lessons');
  assert.match(fs.readFileSync(path.join(dir, LESSONS), 'utf8'), /briefs of open tasks under plans\//);
});
