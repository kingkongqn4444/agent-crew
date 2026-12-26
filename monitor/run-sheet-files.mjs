// File rules shared by the run sheet CLIs: which plan may be touched, atomic writes and locks.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** The project the CLI works for. */
export const projectRoot = () => fs.realpathSync(process.env.CLAUDE_PROJECT_DIR || process.cwd());

const repoOf = (dir) => {
  const r = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};

/**
 * The project a plan belongs to: the folder holding plans/<run>/ when it is in the same git repository as
 * the session (which may sit in a subfolder), else the session's project.
 */
export function planRoot(file, root = projectRoot()) {
  const run = path.dirname(path.dirname(file));
  if (path.basename(run) !== 'plans') return root;
  const repo = repoOf(root);
  return repo && repoOf(path.dirname(file)) === repo ? path.dirname(run) : root;
}

/** Real path of a plan file of this project; throws otherwise. */
export function resolvePlan(planArg, root = projectRoot()) {
  if (!planArg || !planArg.endsWith('.md') || !fs.existsSync(planArg)) throw new Error(`no plan file: ${planArg || '(missing)'}`);
  const file = fs.realpathSync(planArg);
  if (!file.startsWith(planRoot(file, root) + path.sep)) throw new Error(`plan is outside the project ${root}: ${file}`);
  return file;
}

/** Write through a temp file + rename so a reader never sees half a file. */
export function writeAtomic(file, text) {
  const temp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temp, text);
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

const STALE_MS = 60_000;
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
const tryCreate = (file) => {
  try { fs.writeFileSync(file, String(process.pid), { flag: 'wx' }); return true; } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  }
};
const older = (file) => Date.now() - (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > STALE_MS;
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
const abandoned = (file) => older(file) && !(Number(read(file)) > 0 && alive(Number(read(file))));

/** Removes a dead process's old lock. A second file makes sure only one waiter does it, so no fresh lock is lost. */
function takeOver(lock) {
  const guard = `${lock}.take`;
  if (!tryCreate(guard)) {
    if (older(guard)) fs.rmSync(guard, { force: true });
    return;
  }
  try { if (abandoned(lock)) fs.rmSync(lock, { force: true }); } finally { fs.rmSync(guard, { force: true }); }
}

/** Runs `work` while holding the lock file; waits about 10 s for it, always releases it. */
export function withLock(lock, work) {
  const wait = Number(process.env.AGENT_CREW_LOCK_WAIT_MS) || 10_000;
  const until = Date.now() + wait;
  while (!tryCreate(lock)) {
    if (abandoned(lock)) takeOver(lock);
    if (Date.now() > until) {
      throw new Error(`could not lock ${lock} after ${wait / 1000} s: another crew command holds it (remove the file if none is running)`);
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 + Math.random() * 60);
  }
  try { return work(); } finally {
    if (read(lock) === String(process.pid)) fs.rmSync(lock, { force: true });
  }
}
