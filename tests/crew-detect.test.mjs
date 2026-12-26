// Stack detection for /crew:setup: reads an allowlist only and reports names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './helpers/fixture.mjs';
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
  assert.deepEqual(detect(project({ 'src/deep/': '', 'docs/': '', '.hidden/': '', 'node_modules/': '', 'dist/': '', 'target/': '' })).folders, ['docs', 'src']);
  const many = project(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`dir${i}/`, ''])));
  assert.ok(render(detect(many)).split('\n').length <= 59);
});
