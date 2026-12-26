#!/usr/bin/env node
// Is the crew getting better: crew-stats.mjs [plan.md] (no argument: every plan under plans/).
// Read-only, at most 5 lines, each number with the count behind it. Exit 0, or 2 when it cannot read.
import fs from 'node:fs';
import path from 'node:path';
import { listAgents, projectDirFor } from '../monitor/agent-monitor-data.mjs';
import { readRunSheet } from '../monitor/run-sheet.mjs';
import { projectRoot, resolvePlan } from '../monitor/run-sheet-files.mjs';
import { readProof } from './crew-verify-proof.mjs';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const size = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)));
const real = (file) => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };

function planFiles(root) {
  const base = path.join(root, 'plans');
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base).sort().map((name) => path.join(base, name, 'plan.md'));
}

/** Adds one plan's units to the totals. A unit without a record is never a pass. */
function addPlan(totals, planFile) {
  const dir = path.dirname(planFile);
  let records;
  try { records = readProof(dir).units; } catch (e) {
    throw new Error(`cannot read ${path.join(dir, 'verify.json')}: ${e.message}`);
  }
  const passed = new Set();
  if (fs.existsSync(path.join(dir, 'verify.json'))) totals.plans.set(real(planFile), passed);
  for (const [n, list] of Object.entries(records)) {
    if (!list.length) continue;
    totals.checked += 1;
    // The latest record says where the unit stands: an earlier pass that now fails does not count.
    if (list.at(-1).ok !== true) {
      if (list.some((r) => r.ok === true)) totals.lapsed += 1;
      else totals.never += 1;
      continue;
    }
    if (list[0].ok === true) totals.first += 1;
    totals.passed += 1;
    totals.repeats += list.filter((r) => r.ok !== true).length;
    passed.add(`U${n}`);
  }
  if (!fs.existsSync(planFile)) return;
  try {
    totals.unproven += readRunSheet(planFile).units.filter((u) => u.status === 'completed' && !records[u.n]?.length).length;
  } catch { totals.unread += 1; }
}

function report(t, agents, onePlan) {
  // Only agents of passed units, retries included: work without proof must not make a pass look dearer.
  const linked = agents.filter((a) => a.runRef && t.plans.get(real(a.runRef.planPath))?.has(a.runRef.unit));
  const unlinked = agents.filter((a) => !a.runRef).length;
  const tokens = linked.reduce((sum, a) => sum + a.readTokens, 0);
  return [
    `crew stats: ${plural(t.plans.size, 'plan')} with verify.json`,
    `passed on the first check: ${t.checked ? `${t.first} of ${plural(t.checked, 'unit')}` : 'no data (0 units with a check record)'}`,
    `repeat checks: ${t.checked ? `${t.repeats} failed before a pass, over ${plural(t.passed, 'passed unit')}; ${plural(t.never, 'unit')} never passed${t.lapsed ? `; ${t.lapsed} failing after a pass` : ''}` : 'no data (0 units with a check record)'}`,
    `tokens re-read per passed unit: ${linked.length && t.passed
      ? `${size(tokens / t.passed)} (${size(tokens)} by ${plural(linked.length, 'linked agent')} / ${plural(t.passed, 'passed unit')})`
      : `no data (${plural(linked.length, 'linked agent')}, ${plural(t.passed, 'passed unit')})`}`,
    `not counted: ${plural(t.unproven, 'completed unit')} with no check record`
      + (onePlan ? '' : `; ${plural(unlinked, 'agent')} without a Run: line`)
      + (t.unread ? `; ${plural(t.unread, 'unreadable plan table')}` : ''),
  ].join('\n');
}

try {
  const root = projectRoot();
  const arg = process.argv[2];
  const totals = { plans: new Map(), checked: 0, first: 0, passed: 0, repeats: 0, never: 0, lapsed: 0, unproven: 0, unread: 0 };
  for (const file of arg ? [resolvePlan(arg, root)] : planFiles(root)) addPlan(totals, file);
  console.log(report(totals, listAgents(projectDirFor(root), Infinity), Boolean(arg)));
} catch (e) {
  console.error(`crew-stats: ${e.message}`);
  process.exitCode = 2;
}
