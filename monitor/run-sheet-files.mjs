// File rules shared by the run sheet CLIs: which plan may be touched, and atomic writes.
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
