// The run report's data: finds run sheets (plans/*/plan.md), joins their units with agents by `runRef`
// and derives an honest state for every step. Read-only; buildRun is pure apart from the unit and preflight files.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readRunSheet, sheetKey } from './run-sheet.mjs';
import { isTesting, stageOf, verifyRecords } from './unit-stage.mjs';

const MAX_RUNS = 8; // newest plans; keeps /api/state small
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const real = (file) => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };
export const runIdOf = (planFile) => crypto.createHash('sha256').update(real(planFile)).digest('hex').slice(0, 12);

/** Missing, out of date (the plan changed since the check), failed or ok. */
export function preflightOf(sheet) {
  let data;
  try { data = JSON.parse(read(path.join(sheet.dir, 'preflight.json'))); } catch { return { state: 'missing', errors: [], warnings: [], units: [] }; }
  const messages = (list) => (Array.isArray(list) ? list.map((x) => String(x?.message ?? x)) : []);
  const state = data?.sheetKey !== sheetKey(sheet) ? 'stale' : data.ok ? 'ok' : 'fail';
  return { state, errors: messages(data?.errors), warnings: messages(data?.warnings), units: Array.isArray(data?.units) ? data.units : [] };
}

/** One unit: the latest attempt drives the ticks. Agent step states are taken as derived by the parser. */
export function buildUnit(unit, attempts = []) {
  const history = [...attempts].sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  const agent = history.at(-1) || null;
  const count = unit.steps.length;
  const wrong = agent && [agent.progress, ...(agent.marks || [])].find((x) => x && x.total !== count);
  const marked = !wrong && agent?.progress ? agent.progress.states : [];
  const gated = unit.status === 'completed' && Boolean(unit.gate);
  const stopped = agent?.status === 'stopped' || agent?.status === 'finished';
  const steps = unit.steps.map((step, i) => {
    let state = marked[i] || 'todo';
    if (state === 'doing' && stopped) state = 'todo';
    if (state === 'todo' && step.done) state = 'done'; // ticked in the sheet, no mark from the agent
    if (gated && (step.done || state === 'done')) state = 'verified';
    const note = wrong ? '' : agent?.marks?.find((m) => m.n === i + 1)?.text || '';
    return { text: step.text, state, note };
  });
  const unreported = agent?.status === 'finished' ? steps.filter((s) => s.state === 'todo').length : 0;
  const blocked = unit.status === 'blocked' ? unit.blocked || '' : null;
  if (blocked !== null && !steps.some((s) => s.state === 'failed')) {
    const next = steps.find((s, i) => s.state !== 'done' && !unit.steps[i].done);
    if (next) next.state = 'failed';
  }
  const state = unit.status === 'blocked' ? 'blocked'
    : unit.status === 'completed' ? (gated ? 'verified' : 'unproven')
    : agent ? agent.status : unit.status === 'in-progress' ? 'started' : 'waiting';
  return {
    n: unit.n, name: unit.name, agent: unit.agent, owns: unit.owns, depends: unit.depends, gate: unit.gate, blocked,
    state, steps, unreported, noMarks: Boolean(agent && !agent.progress && !agent.marks?.length),
    notice: wrong ? { total: wrong.total, expected: count } : null,
    agentId: agent?.id || null, attempts: history.map(({ id, status, startedAt }) => ({ id, status, startedAt })),
  };
}

/** A run sheet joined with the agents whose brief starts `Run: <that plan> U<n>` (builders) or `Review: ...` (reviewers). */
export function buildRun(sheet, agents) {
  const plan = real(sheet.planFile);
  const linked = (key) => agents.filter((a) => a[key] && real(a[key].planPath) === plan);
  const mine = linked('runRef'), reviewers = linked('reviewRef');
  const records = verifyRecords(sheet.dir), open = new Set(sheet.units.filter((u) => u.status !== 'completed').map((u) => u.n));
  const { units: checked, ...preflight } = preflightOf(sheet);
  const units = sheet.units.map((u) => {
    const unit = buildUnit(u, mine.filter((a) => a.runRef.unit === `U${u.n}`));
    const stage = stageOf({
      unit, sheetUnit: u, agent: mine.find((a) => a.id === unit.agentId), open, testing: isTesting(sheet.dir, u.n),
      records: Array.isArray(records[u.n]) ? records[u.n] : [], reviews: reviewers.filter((a) => a.reviewRef.unit === `U${u.n}`),
    });
    return { ...unit, stage, estimate: checked.find((x) => x.n === u.n)?.estimate || null };
  });
  const steps = units.flatMap((u) => u.steps);
  const title = read(plan).match(/^---\r?\n[\s\S]*?^title:[ \t]*["']?(.*?)["']?\s*$/m)?.[1];
  return {
    id: runIdOf(plan), name: path.basename(sheet.dir), title: title || path.basename(sheet.dir),
    project: path.basename(path.resolve(sheet.dir, '../..')), planFile: sheet.planFile, preflight, units,
    live: [...mine, ...reviewers].some((a) => a.status === 'running'),
    counts: {
      steps: steps.length, said: steps.filter((s) => s.state === 'done' || s.state === 'verified').length,
      units: units.length, verified: units.filter((u) => u.state === 'verified').length,
    },
  };
}

/** A plan an agent's brief names. It comes from a transcript, so only an absolute path to a plan.md file counts. */
function namedPlan(file) {
  try {
    return path.isAbsolute(file) && file.endsWith('/plan.md') && fs.statSync(file).isFile() && path.basename(real(file)) === 'plan.md';
  } catch { return false; }
}

/** Run sheets under each root's plans/, named by agents or given by --plan: active ones first, then newest. */
export function findRuns({ roots, agents, planArg }) {
  const files = new Map(); // real path -> mtime
  const add = (file) => { try { files.set(fs.realpathSync(file), fs.statSync(file).mtimeMs); } catch { /* not there */ } };
  for (const root of new Set(roots.filter(Boolean))) {
    let dirs = [];
    try { dirs = fs.readdirSync(path.join(root, 'plans')); } catch {}
    for (const d of dirs) add(path.join(root, 'plans', d, 'plan.md'));
  }
  for (const ref of agents.flatMap((a) => a.runRef || a.reviewRef || [])) if (namedPlan(ref.planPath)) add(ref.planPath);
  if (planArg) add(planArg);
  const given = planArg && real(planArg);
  const active = new Set(agents.filter((a) => (a.runRef || a.reviewRef) && (a.status === 'running' || a.status === 'quiet')).map((a) => real((a.runRef || a.reviewRef).planPath)));
  const newest = [...files].sort((a, b) => (b[0] === given) - (a[0] === given) || active.has(b[0]) - active.has(a[0]) || b[1] - a[1]).slice(0, MAX_RUNS * 2);
  const runs = [];
  for (const [file] of newest) {
    try {
      const run = buildRun(readRunSheet(file), agents);
      if (run.units.length) runs.push(run);
    } catch { /* unreadable this tick */ }
    if (runs.length === MAX_RUNS) break;
  }
  const chosen = runs.find((r) => given && real(r.planFile) === given) || runs.find((r) => r.live) || runs[0];
  return { runs, runId: chosen?.id || null };
}
