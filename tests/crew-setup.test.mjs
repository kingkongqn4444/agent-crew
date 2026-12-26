// Project setup command: detection from an allowlist, the edit-protecting hash, and no secrets in the pack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir, ROOT } from './helpers/fixture.mjs';
import { detect, render } from '../scripts/crew-detect.mjs';

/** A temp project holding `files`; object contents are written as JSON, a trailing slash makes a folder. */
function project(files = {}) {
  const dir = tempDir();
  for (const [name, body] of Object.entries(files)) {
    const p = path.join(dir, name);
    fs.mkdirSync(name.endsWith('/') ? p : path.dirname(p), { recursive: true });
    if (!name.endsWith('/')) fs.writeFileSync(p, typeof body === 'string' ? body : JSON.stringify(body));
  }
  return dir;
}
const SCRIPTS = { test: 'x', build: 'x', lint: 'x', typecheck: 'x', dev: 'x' };

for (const [pm, lock] of [['npm', 'package-lock.json'], ['pnpm', 'pnpm-lock.yaml'], ['yarn', 'yarn.lock'], ['bun', 'bun.lock'], ['bun', 'bun.lockb']]) {
  test(`Node with ${lock}: ${pm} and its run commands`, () => {
    const d = detect(project({ 'package.json': { scripts: SCRIPTS }, [lock]: '' }));
    assert.deepEqual(d.stack, ['Node']);
    assert.deepEqual(d.packageManager, [pm]);
    for (const k of ['test', 'build', 'lint', 'typecheck']) assert.deepEqual(d.commands[k], [`${pm} run ${k}`]);
  });
}

test('Node: packageManager field wins; without it or a lockfile the manager is not detected', () => {
  assert.deepEqual(detect(project({ 'package.json': { packageManager: 'pnpm@9.1.0' }, 'yarn.lock': '' })).packageManager, ['pnpm']);
  const d = detect(project({ 'package.json': { scripts: { test: 'x' } } }));
  assert.deepEqual(d.packageManager, []);
  assert.deepEqual(d.commands.test, ['npm run test']);
  assert.deepEqual(d.commands.lint, []);
});

test('Python: pytest only when pyproject names it; manager from the lockfile', () => {
  const d = detect(project({ 'pyproject.toml': '[tool.pytest.ini_options]\n', 'uv.lock': '' }));
  assert.deepEqual([d.stack, d.packageManager, d.commands.test], [['Python'], ['uv'], ['uv run pytest']]);
  assert.deepEqual(detect(project({ 'pyproject.toml': '[tool.poetry]\n[tool.poetry.group.dev.dependencies]\npytest = "^8"\n' })).commands.test, ['poetry run pytest']);
  assert.deepEqual(detect(project({ 'pyproject.toml': '[project]\nname = "a"\n# pytest later\n' })).commands.test, []);
});

test('Rust, Go, Flutter and Dart get their default test command', () => {
  const one = (files) => { const d = detect(project(files)); return [d.stack, d.packageManager, d.commands.test]; };
  assert.deepEqual(one({ 'Cargo.toml': '[package]\n' }), [['Rust'], ['cargo'], ['cargo test']]);
  assert.deepEqual(one({ 'go.mod': 'module a\n' }), [['Go'], ['go modules'], ['go test ./...']]);
  assert.deepEqual(one({ 'pubspec.yaml': 'dependencies:\n  flutter:\n    sdk: flutter\n' }), [['Flutter'], ['flutter pub'], ['flutter test']]);
  assert.deepEqual(one({ 'pubspec.yaml': 'name: a\n' }), [['Dart'], ['dart pub'], ['dart test']]);
});

test('mixed project: every stack, Makefile targets, and monorepo workspaces with a note', () => {
  const d = detect(project({
    'package.json': { workspaces: ['packages/*'], scripts: { 'type-check': 'x' } }, 'package-lock.json': '',
    'go.mod': '', Makefile: 'VAR := 1\n.PHONY: lint build\nlint: deps\n\tgolint\nbuild:\n\tgo build\n',
  }));
  assert.deepEqual(d.stack, ['Node', 'Go']);
  assert.deepEqual(d.packageManager, ['npm', 'go modules']);
  assert.deepEqual(d.commands, { test: ['go test ./...'], build: ['make build'], lint: ['make lint'], typecheck: ['npm run type-check'] });
  assert.deepEqual(d.workspaces, ['packages/*']);
  assert.match(render(d), /root commands only/i);
});

test('empty project: everything is "not detected" and the pack still has a rules section', () => {
  const body = render(detect(project()));
  for (const k of ['Stack', 'Package manager', 'Test', 'Build', 'Lint', 'Typecheck', 'Top-level folders']) assert.match(body, new RegExp(`${k}: not detected`));
  assert.match(body, /## Project rules/);
});

test('folders: one level, no dot folders, node_modules or build output; a huge project stays within 60 lines', () => {
  assert.deepEqual(detect(project({ 'src/deep/': '', 'docs/': '', '.git/': '', 'node_modules/': '', 'dist/': '', 'target/': '' })).folders, ['docs', 'src']);
  const many = project(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`dir${i}/`, ''])));
  assert.ok(render(detect(many)).split('\n').length <= 59);
});

const setup = (dir) => spawnSync(process.execPath, [path.join(ROOT, 'scripts/crew-setup.mjs'), dir], { encoding: 'utf8' });
const packPath = (dir) => path.join(dir, '.claude/crew-context.md');
const pack = (dir) => fs.readFileSync(packPath(dir), 'utf8');

test('hash rule: first run writes a hashed pack, an unchanged rerun leaves it identical', () => {
  const dir = project({ 'package.json': { scripts: { test: 'x' } } });
  const first = setup(dir);
  assert.equal(first.status, 0, first.stderr);
  const written = pack(dir);
  assert.match(written, /^<!-- crew-context sha256:[0-9a-f]{64} -->\n# Crew context\n/);
  assert.match(first.stdout, /`npm run test`/);
  assert.equal(setup(dir).status, 0);
  assert.equal(pack(dir), written);
});

test('hash rule: an unedited pack follows the project', () => {
  const dir = project({ 'go.mod': '' });
  setup(dir);
  fs.writeFileSync(path.join(dir, 'Cargo.toml'), '');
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
    assert.match(r.stdout, /Not written/);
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
  const r = setup(dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(pack(dir), /npm run build/);
  assert.doesNotMatch(r.stdout + r.stderr + pack(dir), /SECRET123/);
});

test('symlinks that leave the project are neither read nor written through', () => {
  const outside = project({ 'package.json': { scripts: { test: 'x' } }, 'notes.md': 'keep' });
  const dir = project({ '.claude/': '' });
  fs.symlinkSync(path.join(outside, 'package.json'), path.join(dir, 'package.json'));
  fs.symlinkSync(outside, path.join(dir, 'linked'));
  assert.deepEqual([detect(dir).stack, detect(dir).folders], [[], []]);
  fs.symlinkSync(path.join(outside, 'new.md'), packPath(dir));
  assert.match(setup(dir).stdout, /Not written/);
  assert.equal(fs.existsSync(path.join(outside, 'new.md')), false);
  const linkedDir = project();
  fs.symlinkSync(outside, path.join(linkedDir, '.claude'));
  assert.match(setup(linkedDir).stdout, /Not written/);
  assert.equal(fs.existsSync(path.join(outside, 'crew-context.md')), false);
});

test('a missing project folder exits 1 with a message', () => {
  const r = setup(path.join(tempDir(), 'nope'));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not a folder/);
});

test('the setup command runs the script, shows its output and is at most 8 lines', () => {
  const md = fs.readFileSync(path.join(ROOT, 'commands/setup.md'), 'utf8');
  assert.match(md, /^---\ndescription: .{20,}\n---\n/);
  assert.match(md, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/crew-setup\.mjs" "\$PWD"/);
  assert.match(md, /do not explore/i);
  assert.ok(md.trimEnd().split('\n').length <= 8);
});
