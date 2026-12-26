// Which files are secret, and what a crew agent may delete: things inside the project, its worktrees and the temp
// folders, never those folders themselves, and never work that git has not saved yet.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { skipOptions } from './guard-shell-unwrap.mjs';
import { UNKNOWN } from './guard-shell-words.mjs';

const under = (dir, p) => p !== dir && p.startsWith(dir === '/' ? '/' : `${dir}/`);
const readLine = (file) => { try { return fs.readFileSync(file, 'utf8').trim(); } catch { return ''; } };
const entries = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/** The path with links followed as far as it exists. */
function real(p) {
  try { return fs.realpathSync(p); } catch { return path.dirname(p) === p ? p : path.join(real(path.dirname(p)), path.basename(p)); }
}
export const resolvePath = (p, cwd) => path.resolve(cwd ?? '/', p);

function gitRoot(dir) {
  for (let d = dir; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    if (path.dirname(d) === d) return null;
  }
}
/** The main checkout and every linked worktree of the repo at root. */
function checkouts(root) {
  const link = readLine(path.join(root, '.git')).match(/^gitdir: (.+)\/worktrees\/[^/]+$/)?.[1];
  const git = link ? path.resolve(root, link) : path.join(root, '.git');
  const linked = entries(path.join(git, 'worktrees')).map((e) => readLine(path.join(git, 'worktrees', e.name, 'gitdir')));
  return [root, path.dirname(git), ...linked.filter(Boolean).map((f) => path.dirname(f))];
}

/** Filled once per call: zones = { cwd } gains projects and temps. */
function load(zones) {
  if (zones.projects) return zones;
  const home = real(process.env.HOME || os.homedir());
  const starts = [zones.cwd, process.env.CLAUDE_PROJECT_DIR].filter(Boolean).map(real);
  const roots = starts.map((s) => { const git = gitRoot(s); return git && git !== home ? git : s; });
  // A session started in the home folder has no project that could be told apart from the user's own files.
  zones.projects = [...new Set(roots.flatMap(checkouts).map(real))].filter((r) => r !== '/' && r !== home && !under(r, home));
  zones.temps = [...new Set(['/tmp', '/var/tmp', os.tmpdir(), process.env.AGENT_CREW_TMP].filter(Boolean).map(real))];
  return zones;
}

export function inTemp(p, zones) {
  const { projects, temps } = load(zones);
  const file = real(p);
  return temps.some((t) => under(t, file)) && !projects.some((r) => r === file || under(r, file));
}

// ---- Secret files
export const TEMPLATE = /\.(example|sample|template)$/i;
const SECRET = [/^\.env($|[.*?[{])/i, /^[^\s'"()]+\.(pem|key)$/i, /^\.netrc$/i];
const SECRET_PATH = [/\/\.ssh\/(id_|\*)[^/]*$/i, /\/\.aws\/credentials$/i];

/** Files an agent made in a temp folder (test keys, fixtures) are not the user's secrets. */
export function isSecret(word, cwd, zones) {
  const name = path.basename(word);
  if (!name || TEMPLATE.test(name) || /\.pub$/i.test(name)) return false;
  const file = resolvePath(word, cwd);
  return (SECRET.some((r) => r.test(name)) || SECRET_PATH.some((r) => r.test(file))) && !inTemp(file, zones);
}

/** A file name pattern as a regular expression. */
export const globPattern = (glob) => new RegExp(`^${glob.replace(/[.+^$()|\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.')
  .replace(/\{([^{}]*)\}/g, (_, list) => `(${list.replaceAll(',', '|')})`).replace(/\[(?![^\]]+\])|[{}]/g, '\\$&')}$`);

/** The first real .env file a recursive search of `target` would read, or undefined. Very large trees are read in part. */
export function findEnvFile(target, cwd, zones, { skipFile, skipDir }) {
  if (target.includes(UNKNOWN) || (!cwd && !path.isAbsolute(target))) return undefined;
  const start = resolvePath(target, cwd), last = path.basename(start);
  const queue = /[*?[]/.test(last)
    ? entries(path.dirname(start)).filter((e) => e.isDirectory() && !e.name.startsWith('.') && globPattern(last).test(e.name)).map((e) => path.join(path.dirname(start), e.name))
    : [start];
  if (inTemp(start, zones) || start.split('/').includes('node_modules')) return undefined;
  for (let i = 0; i < queue.length && i < 1500; i++) {
    for (const e of entries(queue[i])) {
      if (e.isDirectory()) { if (!/^(node_modules|\.git)$/.test(e.name) && !skipDir(e.name)) queue.push(path.join(queue[i], e.name)); }
      else if (e.isFile() && /^\.env($|\.)/i.test(e.name) && !TEMPLATE.test(e.name) && !skipFile(e.name)) return path.join(queue[i], e.name);
    }
  }
  return undefined;
}

// ---- Deleting
/** Why this target must not be deleted with everything in it, or null. An unknown part counts as empty: the usual accident. */
function deleteRefusal(target, cwd, zones) {
  const { projects, temps } = load(zones);
  if (target.startsWith(UNKNOWN) || (!path.isAbsolute(target) && !cwd)) return 'a path only the shell knows (write the full path instead)';
  let p = path.resolve(cwd ?? '/', target.replaceAll(UNKNOWN, ''));
  while (/^[*.?![\]{},]*\*[*.{},]*$/.test(path.basename(p))) p = path.dirname(p); // dir/* is everything in dir
  p = path.join(real(path.dirname(p)), path.basename(p)); // a link itself may go, what it points to stays
  if (p.split('/').includes('.git')) return 'the .git folder';
  const roots = [...projects, ...temps];
  if (roots.some((r) => r === p || under(p, r))) return 'a whole project, worktree or temp folder';
  return roots.some((r) => under(r, p)) ? null : 'a path outside the project and temp folders';
}

/** Is one of the letters (-rf) or the long form among the options? */
export const hasFlag = (args, letters, long) => args.some((a) => a === long || (/^-[a-zA-Z][\w.]*$/.test(a) && [...letters].some((l) => a.includes(l))));

export function deletesPath({ name, args, cwd }, zones) {
  if (name !== 'rm' || !hasFlag(args, 'rR', '--recursive')) return null;
  const end = args.indexOf('--');
  const targets = args.filter((a, i) => (end >= 0 && i > end) || !a.startsWith('-'));
  const why = targets.map((t) => deleteRefusal(t, cwd, zones)).find(Boolean);
  return why && `a recursive delete of ${why}`;
}

/** Throwing away or hiding uncommitted work, which may belong to another agent in the same checkout. */
export function discardsWork({ name, args, cwd }, zones) {
  if (name !== 'git') return null;
  const at = skipOptions(args, '-C -c --git-dir --work-tree');
  const moved = args.slice(0, at).indexOf('-C');
  const dir = moved >= 0 ? resolvePath(args[moved + 1], cwd) : cwd;
  if (dir && inTemp(dir, zones)) return null;
  const [command, ...rest] = args.slice(at);
  const cut = rest.indexOf('--');
  const options = cut < 0 ? rest : rest.slice(0, cut);
  const words = options.filter((a, i) => !a.startsWith('-') && !['-s', '--source'].includes(options[i - 1]));
  // One named file may be restored; a folder, a pattern or everything may not.
  const many = [...(cut < 0 || command === 'restore' ? words : []), ...(cut < 0 ? [] : rest.slice(cut + 1))]
    .some((p) => /[*?[]|^:|\/$|^(.*\/)?\.{1,2}$/.test(p) || isDir(resolvePath(p, dir)));
  const hit = {
    reset: () => options.includes('--hard'),
    clean: () => hasFlag(options, 'f', '--force') && !hasFlag(options, 'n', '--dry-run'),
    checkout: () => hasFlag(options, 'f', '--force') || (many && !hasFlag(options, 'bB', '--orphan')),
    switch: () => hasFlag(options, 'f', '--force') || options.includes('--discard-changes'),
    restore: () => many && (!hasFlag(options, 'S', '--staged') || hasFlag(options, 'W', '--worktree')),
    stash: () => /^(-.*|push|save|drop|clear|)$/.test(rest[0] ?? ''),
    worktree: () => rest[0] === 'remove' && hasFlag(rest, 'f', '--force'),
  };
  return Object.hasOwn(hit, command ?? '') && hit[command]() && `git ${command}, which throws away or hides uncommitted work`;
}

const DB_CLIENT = /^(psql|mysql|mariadb|sqlite3|sqlcmd|duckdb|clickhouse-client|cockroach)$/;
const DROPS = /\b(drop\s+[a-z]+\s+\S|truncate\s+["`\w])/i;
export function dropsData({ name, args, cwd, stdin }, zones) {
  const own = args.slice(skipOptions(args, '-cmd -separator -init'));
  const resets = name === 'prisma' && (/^migrate reset\b/.test(own.join(' ')) || args.some((a) => /^--(force-reset|accept-data-loss)$/.test(a)));
  if (resets) return 'resetting the database through prisma';
  if (name === 'dropdb') return 'dropping a database';
  if (!DB_CLIENT.test(name) || !DROPS.test([...args, stdin ?? ''].join('\n'))) return null;
  // SQLite and DuckDB name a file: in memory or in a temp folder it is the agent's own.
  if (/^(sqlite3|duckdb)$/.test(name) && (!own[0] || own[0] === ':memory:' || inTemp(resolvePath(own[0], cwd), zones))) return null;
  return `DROP or TRUNCATE through ${name}`;
}
