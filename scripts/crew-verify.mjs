#!/usr/bin/env node
// Prove a unit by running its checks: crew-verify.mjs <plan.md> <n> [--cwd <worktree>] [--score "clarity=4, fit=5"]
// Prints at most 12 lines, appends to verify.json beside the plan. Exit 0 pass, 1 fail, 2 cannot run.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { preflightOf } from '../monitor/agent-monitor-runs.mjs';
import { runningFile } from '../monitor/unit-stage.mjs';
import { readRunSheet } from '../monitor/run-sheet.mjs';
import { planRoot, resolvePlan } from '../monitor/run-sheet-files.mjs';
import { detect } from './crew-detect.mjs';
import { fingerprint, unmatched } from './crew-verify-files.mjs';
import { addRecord, scoreRounds, unitRecords } from './crew-verify-proof.mjs';

const TIMEOUT_MS = Number(process.env.AGENT_CREW_CHECK_TIMEOUT_MS) || 10 * 60 * 1000;
const MAX_LINES = 12, MAX_ROUNDS = 3, PASS_SCORE = 4;
const SCORE_ONLY = ['marketing', 'image', 'design']; // a project's tests say nothing about these
const running = new Set();

/** Kill a check and everything it started (it leads its own process group). */
function killGroup(pid) {
  try { process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ }
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => { running.forEach(killGroup); process.exit(2); });
}

function parseArgs([plan, unit, ...rest]) {
  const opts = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i].replace(/^--/, '');
    if (!['cwd', 'score'].includes(key) || rest[i + 1] === undefined) throw new Error(`bad option: ${rest[i]}`);
    opts[key] = rest[i + 1];
  }
  if (!/^U?\d+$/i.test(unit || '')) throw new Error('usage: crew-verify.mjs <plan.md> <n> [--cwd <dir>] [--score "name=4, ..."]');
  return { plan, n: Number(unit.replace(/^u/i, '')), ...opts };
}

function parseScores(text) {
  return Object.fromEntries(text.split(',').map((part) => {
    const m = part.match(/^\s*(\p{L}[\p{L}\p{M}\p{N}_ -]*?)\s*=\s*([1-5])\s*$/u);
    if (!m) throw new Error(`bad score "${part.trim()}": use "name=1..5, ..."`);
    return [m[1], Number(m[2])];
  }));
}

/** Run one command, all output to `log`. Exit 124 = over the time limit. */
function run(cmd, cwd, log) {
  const fd = fs.openSync(log, 'w');
  const started = Date.now();
  return new Promise((resolve) => {
    // pipefail: a failing command must not be hidden by the one it pipes into.
    const child = spawn('bash', ['-o', 'pipefail', '-c', cmd], { cwd, detached: true, stdio: ['ignore', fd, fd] });
    let slow = false;
    const timer = setTimeout(() => { slow = true; killGroup(child.pid); }, TIMEOUT_MS);
    running.add(child.pid);
    const done = (exit) => {
      clearTimeout(timer);
      killGroup(child.pid); // nothing a check leaves in the background survives it
      running.delete(child.pid);
      fs.closeSync(fd);
      resolve({ cmd, exit, ms: Date.now() - started, slow, log });
    };
    child.on('error', () => done(127));
    child.on('exit', (code, signal) => done(slow ? 124 : code ?? 128 + os.constants.signals[signal]));
  });
}

/** Tells the board that this unit is being tested while `work` runs. The board is a view: a marker that cannot be written stops nothing. */
async function whileMarked(file, work) {
  const clear = () => { try { fs.rmSync(file, { force: true }); } catch { /* the board ignores a dead process's marker */ } };
  try { fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: new Date().toISOString() })); } catch { /* read-only folder */ }
  process.once('exit', clear); // also on SIGINT and SIGTERM
  try { return await work(); } finally { clear(); }
}

const short = (text) => (text.length > 160 ? `${text.slice(0, 157)}...` : text);

/** Last non-empty lines of a log, without colour codes; reads only the end of the file. */
function tail(log, count) {
  if (count < 1) return [];
  const size = fs.statSync(log).size, length = Math.min(size, 8192), buf = Buffer.alloc(length);
  const fd = fs.openSync(log, 'r');
  fs.readSync(fd, buf, 0, length, size - length);
  fs.closeSync(fd);
  return buf.toString('utf8').replace(/\x1b\[[0-9;]*m/g, '').split(/[\r\n]+/).filter((l) => l.trim()).slice(-count).map((l) => `    ${short(l)}`);
}

function report(head, results, notes) {
  const rows = results.map((r) => `${r.exit ? 'FAIL' : 'pass'} ${short(r.cmd)} - exit ${r.exit}${r.slow ? ' (over the time limit)' : ''}${r.exit === 141 ? ' (a pipe closed early)' : ''}, ${(r.ms / 1000).toFixed(1)}s, log ${r.log}`);
  const failed = results.filter((r) => r.exit).length;
  const room = MAX_LINES - 1 - notes.length - rows.length;
  const lines = [head];
  for (const [i, r] of results.entries()) {
    lines.push(rows[i]);
    if (r.exit) lines.push(...tail(r.log, Math.min(6, Math.floor(room / failed))));
  }
  const fit = MAX_LINES - notes.length;
  if (lines.length > fit) lines.splice(fit - 1, lines.length, `+${lines.length - fit + 1} more lines: see verify.json`);
  console.log([...lines, ...notes].join('\n'));
}

async function runChecks(sheet, unit, cwd) {
  if (!unit.checks.length && SCORE_ONLY.includes(unit.kind)) {
    throw new Error(`no check for U${unit.n}: ${unit.kind} work is judged with --score "name=1..5, ...", or add a "- Check:" line`);
  }
  const commands = unit.checks.length ? unit.checks
    : ['typecheck', 'lint', 'test'].flatMap((kind) => detect(cwd).commands[kind]);
  if (!commands.length) throw new Error(`no check for U${unit.n}: add a "- Check: \`command\`" line to its brief, or judge it with --score`);
  const base = path.join(process.env.AGENT_CREW_TMP || path.join(os.tmpdir(), 'agent-crew'), 'checks');
  fs.mkdirSync(base, { recursive: true });
  const logs = fs.mkdtempSync(path.join(base, `u${unit.n}-`));
  const results = [];
  for (const [i, cmd] of commands.entries()) results.push(await run(cmd, cwd, path.join(logs, `${i + 1}.log`)));
  return results;
}

async function main(argv) {
  const { plan, n, cwd: cwdArg, score } = parseArgs(argv);
  const planFile = resolvePlan(plan);
  const root = planRoot(planFile);
  const sheet = readRunSheet(planFile);
  const unit = sheet.units.find((u) => u.n === n);
  if (!unit) throw new Error(`no unit ${n} in the phase table`);
  const { state } = preflightOf(sheet);
  if (state !== 'ok') throw new Error(`preflight is ${state}: run crew-preflight.mjs on this plan first`);
  const cwd = fs.realpathSync(cwdArg || root);
  if (!fs.statSync(cwd).isDirectory()) throw new Error(`--cwd is not a folder: ${cwd}`);

  const missing = unmatched(cwd, root, unit.owns);
  if (missing.length) {
    throw new Error(`U${n} Owns matches no file in ${cwd}, now or in git: ${missing.join(', ')} (fix the entry, or point --cwd at the project folder)`);
  }
  const before = fingerprint(cwd, unit.owns);
  const record = { at: new Date().toISOString(), kind: 'checks', agent: unit.agent || null, ok: false, cwd, fingerprint: before, checks: [] };
  const notes = before === null ? ['note: not a git folder, so later file changes are not detected'] : [];
  let results = [];
  if (score !== undefined) {
    if (unit.checks.length) throw new Error(`U${n} has Check lines: a score cannot replace them`);
    const scores = parseScores(score);
    if (scoreRounds(unitRecords(sheet.dir, n)) >= MAX_ROUNDS) throw new Error(`U${n} failed ${MAX_ROUNDS} rounds of scoring: ask the user`);
    Object.assign(record, { kind: 'score', scores, ok: Object.values(scores).every((v) => v >= PASS_SCORE) });
  } else {
    results = await whileMarked(runningFile(sheet.dir, n), () => runChecks(sheet, unit, cwd));
    record.checks = results.map(({ cmd, exit, ms }) => ({ cmd, exit, ms }));
    record.ok = results.every((r) => r.exit === 0);
    // The record keeps the files as they were before the run, so an edit made meanwhile is not blessed.
    if (fingerprint(cwd, unit.owns) !== before) notes.push('note: owned files changed during the run: run it again before closing');
  }
  addRecord(sheet.dir, n, record);
  report(`verify U${n}: ${record.ok ? 'PASS' : 'FAIL'} - ${record.kind === 'score' ? `scored ${score.trim()} (pass needs every score >= ${PASS_SCORE})` : `${results.length} checks in ${cwd}`}`, results, notes);
  return record.ok ? 0 : 1;
}

main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
  console.error(`crew-verify: ${e.message}`);
  process.exitCode = 2;
});
