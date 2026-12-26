// Stack detection for /crew:setup. Reads an allowlist of files only and returns names, never values such as script bodies.
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 1024 * 1024;
const KINDS = ['test', 'build', 'lint', 'typecheck'];
const BUILD_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'coverage', 'vendor', 'venv', '__pycache__', 'Pods', 'DerivedData']);
const NODE_LOCKS = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['package-lock.json', 'npm']];
const PY_LOCKS = [['uv.lock', 'uv'], ['poetry.lock', 'poetry'], ['pdm.lock', 'pdm']];
// Anything outside this (spaces, newlines, "=") is not printed.
const SAFE_NAME = /^[\w.@:/*+-]{1,60}$/;

/** True when `file` resolves (through any symlink) to a place inside `root`. */
export function inside(root, file) {
  const rel = path.relative(fs.realpathSync(root), fs.realpathSync(file));
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** Text of an allowlisted file, or null when it is missing, not a regular file, too big or outside the project. */
function read(root, name) {
  const file = path.join(root, name);
  try {
    const st = fs.statSync(file);
    return st.isFile() && st.size <= MAX_BYTES && inside(root, file) ? fs.readFileSync(file, 'utf8') : null;
  } catch { return null; }
}

function json(text) {
  try { return JSON.parse(text) || {}; } catch { return {}; }
}

function node(root, has, add) {
  const text = read(root, 'package.json');
  if (text === null) return [];
  const pkg = json(text);
  const pm = String(pkg.packageManager || '').match(/^(npm|pnpm|yarn|bun)@/)?.[1] || NODE_LOCKS.find(([f]) => has(f))?.[1];
  add('Node', pm);
  const scripts = Object.keys(pkg.scripts || {});
  for (const kind of KINDS) {
    const name = [kind, ...(kind === 'typecheck' ? ['type-check'] : [])].find((n) => scripts.includes(n));
    if (name) add.command(kind, `${pm || 'npm'} run ${name}`);
  }
  const ws = Array.isArray(pkg.workspaces) ? pkg.workspaces : pkg.workspaces?.packages;
  return Array.isArray(ws) ? ws.filter((w) => typeof w === 'string' && SAFE_NAME.test(w)) : [];
}

function python(root, has, add) {
  const text = read(root, 'pyproject.toml');
  if (text === null) return;
  const lines = text.split('\n').filter((l) => !l.trim().startsWith('#'));
  const pm = PY_LOCKS.find(([f]) => has(f))?.[1] || (lines.some((l) => l.startsWith('[tool.poetry')) ? 'poetry' : undefined);
  add('Python', pm);
  // A pytest config table, a `pytest = ...` key, or "pytest..." in a dependency list.
  if (lines.some((l) => /^\[tool\.pytest|^\s*pytest\s*=|["']pytest(?![\w-])/.test(l))) add.command('test', pm ? `${pm} run pytest` : 'pytest');
}

function others(root, add) {
  if (read(root, 'Cargo.toml') !== null) { add('Rust', 'cargo'); add.command('test', 'cargo test'); }
  if (read(root, 'go.mod') !== null) { add('Go', 'go modules'); add.command('test', 'go test ./...'); }
  const pubspec = read(root, 'pubspec.yaml');
  if (pubspec === null) return;
  const tool = /^\s*sdk:\s*flutter\b/m.test(pubspec) ? 'flutter' : 'dart';
  add(tool === 'flutter' ? 'Flutter' : 'Dart', `${tool} pub`);
  add.command('test', `${tool} test`);
}

function make(root, add) {
  const text = read(root, 'Makefile');
  if (text === null) return;
  for (const kind of KINDS) {
    // A rule line "kind: deps", not a "kind := value" assignment.
    if (new RegExp(`^${kind}[ \\t]*::?(?![:=])`, 'm').test(text)) add.command(kind, `make ${kind}`);
  }
}

export function detect(root) {
  const d = { stack: [], packageManager: [], commands: Object.fromEntries(KINDS.map((k) => [k, []])), folders: [], workspaces: [] };
  const add = (stack, pm) => { d.stack.push(stack); if (pm) d.packageManager.push(pm); };
  add.command = (kind, cmd) => d.commands[kind].push(cmd);
  const has = (name) => fs.existsSync(path.join(root, name));
  d.workspaces = node(root, has, add);
  python(root, has, add);
  others(root, add);
  make(root, add);
  d.folders = fs.readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !BUILD_DIRS.has(e.name) && SAFE_NAME.test(e.name))
    .map((e) => e.name).sort();
  return d;
}

/** At most `max` names on one line. */
const list = (items, max = 30) => !items.length ? 'not detected'
  : items.slice(0, max).join(', ') + (items.length > max ? ` (+${items.length - max} more)` : '');
const code = (cmds) => list(cmds.map((c) => `\`${c}\``));

/** The pack body (everything below the hash line). */
export function render(d) {
  return [
    '# Crew context',
    '',
    `- Stack: ${list(d.stack)}`,
    `- Package manager: ${list(d.packageManager)}`,
    `- Test: ${code(d.commands.test)}`,
    `- Build: ${code(d.commands.build)}`,
    `- Lint: ${code(d.commands.lint)}`,
    `- Typecheck: ${code(d.commands.typecheck)}`,
    `- Top-level folders: ${list(d.folders)}`,
    ...(d.workspaces.length ? [`- Workspaces: ${list(d.workspaces)}`, '- Monorepo: root commands only are listed above; check each workspace for its own.'] : []),
    '',
    '## Project rules',
    '',
    '<!-- Add your own rules here. Once you edit this file, /crew:setup never overwrites it. -->',
    '',
  ].join('\n');
}
