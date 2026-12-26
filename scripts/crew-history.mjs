// What happened to each closed unit, kept per project in .claude/crew-history.jsonl (one JSON record a line).
// Also home of excludeLocally: files crew learns into stay on this machine.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { withLock, writeAtomic } from '../monitor/run-sheet-files.mjs';

export const HISTORY = '.claude/crew-history.jsonl';
const MAX_LINES = 500;

/** Adds `file` (relative to the project) to git's local exclude file once; does nothing outside a repository. */
export function excludeLocally(root, file) {
  const r = spawnSync('git', ['-C', root, 'rev-parse', '--show-prefix', '--git-path', 'info/exclude'], { encoding: 'utf8' });
  if (r.status !== 0) return;
  const [prefix, target] = r.stdout.split('\n');
  // The prefix is set when the project is a subfolder of the repository; glob characters in it are escaped.
  const line = prefix.replace(/[*?[\\]|^[#!]/g, '\\$&') + file;
  const exclude = path.resolve(root, target);
  const old = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
  if (old.split(/\r?\n/).includes(line)) return;
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  fs.appendFileSync(exclude, `${old && !old.endsWith('\n') ? '\n' : ''}${line}\n`);
}

/** Appends one record; past 500 lines the oldest are dropped by an atomic rewrite. */
export function appendHistory(root, record) {
  const file = path.join(root, HISTORY);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  withLock(`${file}.lock`, () => append(root, file, record));
}

function append(root, file, record) {
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  if (st && !st.isFile()) throw new Error(`${HISTORY} is not a regular file`);
  // Hidden before it exists, so it is never there for git to pick up.
  if (!st) excludeLocally(root, HISTORY);
  const old = st ? fs.readFileSync(file, 'utf8') : '';
  const lines = old.split('\n').filter(Boolean);
  const line = JSON.stringify(record);
  if (lines.length < MAX_LINES) fs.appendFileSync(file, `${old && !old.endsWith('\n') ? '\n' : ''}${line}\n`);
  else writeAtomic(file, [...lines, line].slice(-MAX_LINES).join('\n') + '\n');
}

/** The latest record of every plan and unit (later lines win), and how many lines could not be read. */
export function readHistory(root) {
  const file = path.join(root, HISTORY);
  const latest = new Map();
  let skipped = 0;
  for (const line of fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : []) {
    if (!line.trim()) continue;
    let record = null;
    try { record = JSON.parse(line); } catch { /* counted below */ }
    if (typeof record?.plan !== 'string' || !Number.isInteger(record.unit)) skipped += 1;
    else latest.set(JSON.stringify([record.plan, record.unit]), record);
  }
  return { records: [...latest.values()], skipped };
}
