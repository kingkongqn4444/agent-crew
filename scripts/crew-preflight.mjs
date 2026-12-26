#!/usr/bin/env node
// Check a run sheet before launching agents: crew-preflight.mjs <plan.md>
// Prints at most 15 lines, writes preflight.json beside the plan. Exit 0 ok, 1 errors found, 2 cannot run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRunSheet, sheetKey } from '../monitor/run-sheet.mjs';
import { checkRunSheet, bareAgent } from '../monitor/run-sheet-checks.mjs';
import { planRoot, projectRoot, resolvePlan, writeAtomic } from '../monitor/run-sheet-files.mjs';
import { estimator } from '../monitor/run-estimates.mjs';
import { refreshLessons, unusableLessons } from './crew-lessons-file.mjs';

const MAX_LINES = 15;

/** Agent names defined by this plugin, the user and the project. */
function knownAgents(root) {
  const plugin = fileURLToPath(new URL('../agents', import.meta.url));
  const names = new Set();
  for (const dir of [plugin, path.join(os.homedir(), '.claude', 'agents'), path.join(root, '.claude', 'agents')]) {
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (!f.endsWith('.md')) continue;
      names.add(f.slice(0, -3));
      const name = fs.readFileSync(path.join(dir, f), 'utf8').match(/^name:\s*["']?([\w:-]+)/m)?.[1];
      if (name) names.add(bareAgent(name));
    }
  }
  return names;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** At most `room` lines; the last one says how many were left out. */
const capped = (lines, room) => (lines.length <= room ? lines
  : [...lines.slice(0, room - 1), `+${lines.length - room + 1} more in preflight.json`]);

/** Refresh the lessons in the open briefs; returns the lines to print (none without a lessons file). */
function briefLessons(root, units) {
  try {
    const done = refreshLessons(root, units);
    if (!done) return [];
    const { added, left } = done;
    const sum = added.reduce((all, [, n]) => all + n, 0);
    const kept = left.length ? `; left as it is: ${left.map(([n, why]) => `U${n} (${why})`).join(', ')}` : '';
    const lines = [`lessons: ${sum ? `${sum} into ${added.map(([n]) => `U${n}`).join(', ')}` : 'none matched'}${kept}`];
    const bad = unusableLessons(root).map(({ line, why }) => `line ${line} (${why})`);
    if (bad.length) lines.push(`lessons: not used, ${bad.slice(0, 4).join(', ')}${bad.length > 4 ? `, +${bad.length - 4} more` : ''}`);
    return lines;
  } catch (e) {
    return [`lessons: skipped (${e.message})`];
  }
}

function main(planArg) {
  const root = projectRoot();
  const planFile = resolvePlan(planArg, root);
  const sheet = readRunSheet(planFile);
  const { errors, warnings, waves } = checkRunSheet(sheet, { knownAgents: knownAgents(planRoot(planFile, root)) });
  const estimate = estimator(root);
  const units = sheet.units.map((u) => ({
    n: u.n, name: u.name, status: u.status, agent: u.agent, owns: u.owns, depends: u.depends,
    wave: waves[u.n] ?? null, calls: u.calls, steps: u.steps.length, estimate: estimate(u.agent),
  }));
  writeAtomic(path.join(sheet.dir, 'preflight.json'), JSON.stringify({
    version: 1, generatedAt: new Date().toISOString(), planFile: sheet.planFile, sheetKey: sheetKey(sheet),
    ok: !errors.length, errors, warnings, units,
  }, null, 2) + '\n');

  const waveLines = [...new Set(Object.values(waves))].sort((a, b) => a - b)
    .map((w) => `wave ${w}: ${units.filter((u) => u.wave === w).map((u) => `U${u.n} ${u.agent || '?'}`).join(', ')}`);
  const estimates = [...new Map(units.map((u) => [bareAgent(u.agent) || '?', u.estimate]))].map(([agent, e]) => (e
    ? `${agent}: ~${Math.round(e.readTokens / 1000)}K re-read, ~${e.toolCalls} calls (estimate, n=${e.n}, ${e.scope}) per unit`
    : `${agent}: no data for an estimate`));
  const head = `preflight: ${errors.length ? 'FAIL' : 'OK'} - ${plural(units.length, 'unit')}, ${plural(errors.length, 'error')}, ${plural(warnings.length, 'warning')}`;
  const problems = [...errors.map((e) => `ERROR ${e.message}`), ...warnings.map((w) => `warn  ${w.message}`)];
  const table = capped([...waveLines, ...estimates], 6);
  if (!errors.length) table.push(...briefLessons(planRoot(planFile, root), sheet.units));
  const lines = [head, ...capped(problems, MAX_LINES - 1 - table.length), ...table];
  console.log(lines.join('\n'));
  return errors.length ? 1 : 0;
}

try { process.exitCode = main(process.argv[2]); } catch (e) {
  console.error(`crew-preflight: ${e.message}`);
  process.exitCode = 2;
}
