// PreToolUse(Agent): deny the launch of a planned unit whose plan check is missing, failed or out of date.
// Any internal error leaves the launch alone (fail open).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { preflightOf } from '../monitor/agent-monitor-runs.mjs';
import { readRunSheet } from '../monitor/run-sheet.mjs';

const PREFLIGHT = fileURLToPath(new URL('../scripts/crew-preflight.mjs', import.meta.url));
const quoted = (s) => `'${s.replace(/'/g, "'\\''")}'`;
const WHY = {
  missing: 'This run has no plan check yet, so run this and then launch again',
  fail: 'The last plan check for this run failed, so fix its errors and then run this before launching',
  stale: 'The plan changed after its last check, so run this before launching',
};

/** Why the unit must not start yet, or null. */
function refusal(planPath, unit) {
  if (!fs.existsSync(planPath)) return 'There is no run sheet at that path, so fix the Run: line and then check the plan with';
  const sheet = readRunSheet(fs.realpathSync(planPath)); // the phase files sit beside the real plan.md
  if (!sheet.units.some((u) => `U${u.n}` === unit)) return `The plan has no unit ${unit}, so fix the Run: line or add the unit and then run`;
  return WHY[preflightOf(sheet).state] || null;
}

function deny(reason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: {
    hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason,
  } }));
}

try {
  const prompt = JSON.parse(fs.readFileSync(0, 'utf8'))?.tool_input?.prompt;
  // Same first-line pattern as runRefOf() in monitor/transcript-parse.mjs.
  const first = String(prompt ?? '').trimStart().split('\n')[0];
  const ref = first.match(/^Run:\s+(\/.*plan\.md)\s+(U\d+)\b/);
  if (ref) {
    const why = refusal(ref[1], ref[2]);
    if (why) deny(`${why}: node ${quoted(PREFLIGHT)} ${quoted(ref[1])}`);
  } else if (/^Run:.*\bplan\.md\b/.test(first)) {
    deny('This Run: line cannot be read, so the unit would start unchecked. The first line must read exactly: Run: /absolute/path/to/plan.md U<n> (no quotes, U then the number)');
  }
} catch { /* fail open */ }
