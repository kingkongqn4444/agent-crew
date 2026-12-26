// The proof of a unit: verify.json beside the plan, and whether its latest record still stands.
// Shared by crew-verify (writes it) and crew-close (believes it).
import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from '../monitor/run-sheet-files.mjs';
import { fingerprint } from './crew-verify-files.mjs';

const verifyFile = (dir) => path.join(dir, 'verify.json');

/** The whole verify.json; a damaged one is an error, never silently replaced. */
export function readProof(dir) {
  if (!fs.existsSync(verifyFile(dir))) return { version: 1, units: {} };
  const data = JSON.parse(fs.readFileSync(verifyFile(dir), 'utf8'));
  if (data?.version !== 1 || typeof data.units !== 'object') throw new Error(`not a verify.json: ${verifyFile(dir)}`);
  return data;
}

export const unitRecords = (dir, n) => readProof(dir).units[n] || [];

export function addRecord(dir, n, record) {
  const data = readProof(dir);
  (data.units[n] ||= []).push(record);
  writeAtomic(verifyFile(dir), JSON.stringify(data, null, 2) + '\n');
}

/** The Gate line a passing record earns. */
export function gateText(record, round) {
  if (record.kind === 'score') return `scored ${Object.entries(record.scores).map(([k, v]) => `${k}=${v}`).join(', ')} (round ${round})`;
  return record.checks.map((c) => `${c.cmd}: exit ${c.exit}`).join('; ');
}

/** Scoring rounds since the last passing one. */
export function scoreRounds(records) {
  const scored = records.filter((r) => r.kind === 'score');
  return scored.length - 1 - scored.map((r) => r.ok).lastIndexOf(true);
}

/** Gate text of the unit's latest record; throws unless it is a pass and the owned files are as it saw them. */
export function provenGate(dir, unit, fallbackRoot) {
  const records = unitRecords(dir, unit.n);
  const last = records.at(-1);
  const rerun = 'run crew-verify.mjs again';
  if (!last) throw new Error(`no proof for U${unit.n}: run crew-verify.mjs <plan.md> ${unit.n} (or --unproven "<why>")`);
  if (last.ok !== true) throw new Error(`U${unit.n}: the latest check failed, fix it and ${rerun}`);
  // The brief's checks must be the ones that ran: swapping them after a pass would keep an old proof.
  if (unit.checks.length && JSON.stringify(unit.checks) !== JSON.stringify(last.checks.map((c) => c.cmd))) {
    throw new Error(`U${unit.n}: the Check lines changed after the check, ${rerun}`);
  }
  // A removed worktree was merged: its files must then be the same in the project.
  const root = fs.existsSync(last.cwd) ? last.cwd : fallbackRoot;
  if (fingerprint(root, unit.owns) !== last.fingerprint) throw new Error(`U${unit.n}: owned files changed after the check, ${rerun}`);
  // The round that passed: the failed ones before it, plus itself.
  return gateText(last, scoreRounds(records.slice(0, -1)) + 1);
}
