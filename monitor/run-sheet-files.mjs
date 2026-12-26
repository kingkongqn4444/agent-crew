// File rules shared by the run sheet CLIs: which plan may be touched, and atomic writes.
import fs from 'node:fs';
import path from 'node:path';

/** The project the CLI works for. */
export const projectRoot = () => fs.realpathSync(process.env.CLAUDE_PROJECT_DIR || process.cwd());

/** Real path of a plan file inside the project; throws otherwise. */
export function resolvePlan(planArg, root = projectRoot()) {
  if (!planArg || !planArg.endsWith('.md') || !fs.existsSync(planArg)) throw new Error(`no plan file: ${planArg || '(missing)'}`);
  const file = fs.realpathSync(planArg);
  if (!file.startsWith(root + path.sep)) throw new Error(`plan is outside the project ${root}: ${file}`);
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
