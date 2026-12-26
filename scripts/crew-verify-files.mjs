// Which files a unit owns, as they are on disk, and their hash.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { covers, ownBase } from '../monitor/run-sheet-checks.mjs';
import { inside } from './crew-detect.mjs';

const MAX_WALK = 20000;
const SKIP = new Set(['node_modules', '.git', '__pycache__', '.DS_Store']);

/** NUL-separated git output as names, or null when git fails. */
function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.split('\0').filter(Boolean) : null;
}

function walk(root, rel, into) {
  let stat;
  try { stat = fs.lstatSync(path.join(root, rel)); } catch { return; }
  if (!stat.isDirectory()) into.push(rel);
  else for (const name of fs.readdirSync(path.join(root, rel))) if (!SKIP.has(name)) walk(root, `${rel}/${name}`, into);
  if (into.length > MAX_WALK) throw new Error(`an ignored owned folder holds over ${MAX_WALK} files: ${rel}; narrow its Owns entry`);
}

const clean = (entry) => entry.replace(/^(\.\/)+/, '');

/** Files git lists, plus owned literal names and the content of owned folders git ignores. Null outside git. */
function candidates(root, owns) {
  const listed = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  if (!listed) return null;
  const names = new Set([...listed, ...owns.map(clean)]);
  for (const base of new Set(owns.map(ownBase))) {
    if (!base || base.split('/').includes('..') || path.isAbsolute(base)) continue;
    const ignored = spawnSync('git', ['check-ignore', '-q', '--', base], { cwd: root }).status === 0;
    if (!ignored && listed.some((f) => f === base || f.startsWith(`${base}/`))) continue;
    const found = [];
    walk(root, base, found);
    found.forEach((f) => names.add(f));
  }
  return [...names].sort();
}

function isOwnFile(root, name) {
  if (/(^|\/)(verify|preflight)\.json$/.test(name)) return false;
  const file = path.resolve(root, name);
  try { return fs.statSync(file).isFile() && inside(root, file); } catch { return false; } // deleted
}

/** Hash of the unit's owned files under `root`, or null when `root` is not in a git work tree. */
export function fingerprint(root, owns) {
  const names = candidates(root, owns);
  if (!names) return null;
  const hash = crypto.createHash('sha256');
  for (const name of names) {
    if (!owns.some((o) => covers(o, name)) || !isOwnFile(root, name)) continue;
    hash.update(`${name}\0${crypto.createHash('sha256').update(fs.readFileSync(path.resolve(root, name))).digest('hex')}\0`);
  }
  return hash.digest('hex');
}

/**
 * Owns entries that match no file now and none in git: not in HEAD of `cwd`, nor where it branched from
 * the project `root` (so a deletion committed in a worktree still counts). Empty outside git.
 */
export function unmatched(cwd, root, owns) {
  const names = candidates(cwd, owns);
  if (!names) return [];
  const present = names.filter((name) => isOwnFile(cwd, name));
  let missing = owns.filter((o) => !present.some((name) => covers(o, name)));
  const head = git(root, ['rev-parse', 'HEAD'])?.[0].trim();
  const base = head && git(cwd, ['merge-base', 'HEAD', head])?.[0].trim();
  for (const rev of ['HEAD', base]) {
    if (!missing.length || !rev) continue;
    const old = git(cwd, ['ls-tree', '-r', '-z', '--name-only', rev]) || [];
    missing = missing.filter((o) => !old.some((name) => covers(o, name)));
  }
  return missing;
}
