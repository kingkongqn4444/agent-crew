#!/usr/bin/env node
// Record a unit's result in one call:
//   crew-close.mjs <plan.md> <n> [--gate "reviewer: ok"] [--steps all|1,2]   needs a fresh pass from crew-verify
//   crew-close.mjs <plan.md> <n> --unproven "why" [--steps 1,2]               closes without a Gate line
//   crew-close.mjs <plan.md> <n> --blocked "reason" [--steps 1,2]
// Changes only the unit's table status, the Status/Gate/Blocked lines of its metadata block and the named steps. Exit 2 = nothing written.
import fs from 'node:fs';
import path from 'node:path';
import { STATUSES, metaBlock, parseTable, proseLines, readRunSheet, splitCells, stepLines, unitFile } from '../monitor/run-sheet.mjs';
import { planRoot, resolvePlan, writeAtomic } from '../monitor/run-sheet-files.mjs';
import { provenGate } from './crew-verify-proof.mjs';

function parseArgs([plan, unit, ...rest]) {
  const opts = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i].replace(/^--/, '');
    if (!['gate', 'steps', 'blocked', 'unproven'].includes(key) || rest[i + 1] === undefined) throw new Error(`bad option: ${rest[i]}`);
    opts[key] = rest[i + 1].replace(/\s+/g, ' ').trim();
  }
  if (!/^U?\d+$/i.test(unit || '')) throw new Error('usage: crew-close.mjs <plan.md> <n> [--gate "note"] | --blocked "reason" | --unproven "why"');
  if (opts.blocked === '') throw new Error('--blocked needs a reason');
  if (opts.unproven === '') throw new Error('--unproven needs a reason');
  if (opts.unproven && (opts.gate !== undefined || opts.blocked !== undefined)) throw new Error('--unproven goes without --gate and --blocked');
  return { plan, n: Number(unit.replace(/^u/i, '')), ...opts };
}

// Lines keep their "\r" (split on "\n" only), so untouched bytes stay identical.
const eol = (line) => (line.endsWith('\r') ? '\r' : '');

/** Where a new Status line goes: below "## Overview" or the first heading, never above the frontmatter. */
function insertAt(lines) {
  const body = /^\uFEFF?---$/.test(lines[0]) ? lines.indexOf('---', 1) + 1 : 0;
  const rest = lines.slice(body);
  const find = (re) => proseLines(rest).find((i) => re.test(rest[i]));
  return body + ((find(/^## Overview\s*$/) ?? find(/^#{1,6}\s/) ?? -1) + 1);
}

/** Phase file text with new status, evidence and ticks. */
function updateUnit(text, { status, gate, blocked, steps }) {
  const lines = text.split('\n');
  const bare = lines.map((l) => l.replace(/\r$/, ''));
  const found = stepLines(bare);
  const wanted = !steps ? [] : steps === 'all' ? found.map((_, i) => i + 1) : steps.split(',').map(Number);
  for (const s of wanted) {
    if (found[s - 1] === undefined) throw new Error(`no step ${s} (the unit has ${found.length})`);
    lines[found[s - 1]] = lines[found[s - 1]].replace(/^(\s*[-*] )\[ \]/, '$1[x]');
  }
  const block = metaBlock(bare);
  const cr = eol(lines[block ? block.status : 0]);
  const detail = status === 'blocked' ? `- Blocked: ${blocked}` : gate && `- Gate: ${gate}`;
  const added = [`- Status: ${status}`, ...(detail ? [detail] : [])].map((l) => l + cr);
  if (!block) lines.splice(insertAt(bare), 0, ...added);
  else {
    const kept = lines.slice(block.from, block.to + 1).flatMap((l, i) => (block.from + i === block.status ? added
      : /^- (Gate|Blocked):/.test(l) ? [] : [l]));
    lines.splice(block.from, block.to - block.from + 1, ...kept);
  }
  return lines.join('\n');
}

/** plan.md text with only the unit's status cell changed. */
function updatePlan(text, n, status) {
  const lines = text.split('\n');
  const { cols, rows } = parseTable(lines.map((l) => l.replace(/\r$/, '')));
  const row = rows.find((r) => r.n === n);
  if (!row) throw new Error(`no unit ${n} in the phase table`);
  const cells = splitCells(lines[row.line]);
  const [, before, old, after] = cells[cols.status]?.match(/^(\s*)(.*?)(\s*)$/) || [];
  if (old === undefined || (old && !STATUSES.includes(old))) throw new Error(`unit ${n}: status cell is "${old ?? 'missing'}", not a known status`);
  cells[cols.status] = old ? before + status + after : ` ${status} `;
  lines[row.line] = cells.join('|');
  return { text: lines.join('\n'), link: row.values[cols.link] };
}

function main(argv) {
  const { plan, n, gate: note, blocked, unproven, steps } = parseArgs(argv);
  const status = blocked === undefined ? 'completed' : 'blocked';
  const planFile = resolvePlan(plan);
  const table = updatePlan(fs.readFileSync(planFile, 'utf8'), n, status);
  const file = unitFile(path.dirname(planFile), n, table.link);
  if (!file) throw new Error(`unit ${n} has no phase file in the run folder`);
  let gate;
  if (status === 'completed' && !unproven) {
    const sheetUnit = readRunSheet(planFile).units.find((u) => u.n === n);
    gate = [provenGate(path.dirname(planFile), sheetUnit, planRoot(planFile)), note].filter(Boolean).join('; ');
  }
  const unit = updateUnit(fs.readFileSync(file, 'utf8'), { status, gate, blocked, steps });
  writeAtomic(file, unit);
  writeAtomic(planFile, table.text); // the row last: it is what says "done"
  console.log(`U${n} ${status}: ${blocked ?? gate ?? `unproven: ${unproven}`}${steps ? ` (steps ${steps})` : ''}`);
}

try { main(process.argv.slice(2)); } catch (e) {
  console.error(`crew-close: ${e.message}`);
  process.exitCode = 2;
}
