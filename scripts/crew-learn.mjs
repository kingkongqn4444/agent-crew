#!/usr/bin/env node
// crew-learn.mjs [--kind x]: what crew would do differently in this project, with counts. Reads only; the user decides.
// An answered suggestion is remembered as a line under "## Project rules" in .claude/crew-context.md (see commands/setup.md).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectRoot } from '../monitor/run-sheet-files.mjs';
import { inside } from './crew-detect.mjs';
import { readHistory } from './crew-history.mjs';
import { readLessons } from './crew-lessons-file.mjs';

const MIN_UNITS = 5, BAD_SHARE = 0.4, SAME_COMMAND = 3, SHARED_WORDS = 0.8, STALE_AFTER = 20, WINDOW = 20, MAX_LINES = 12;
const LADDER = ['crew-run', 'crew-dev', 'crew-arch'];
// Kinds where a strong agent that never fails may be more than the work needs; never design.
const CHEAPER_OK = ['code', 'test', 'docs', 'ops'];

const agentName = (name) => String(name ?? '').trim().toLowerCase().replace(/^crew\s*:\s*/, '');
const firstTry = (r) => r.result === 'completed' && !r.failedChecks;
const oneLine = (text) => String(text).replace(/[\p{Cc}\u2028\u2029]+/gu, ' ');
const plain = (text) => oneLine(text).replace(/\s+/g, ' ').trim().toLowerCase();

/** The "## Project rules" part of the context pack: the user's answers. Empty when there is none. */
function projectRules(root) {
  const file = path.join(root, '.claude/crew-context.md');
  if (!fs.existsSync(file) || !inside(root, file) || !fs.statSync(file).isFile()) return '';
  const after = fs.readFileSync(file, 'utf8').split(/^##[ \t]*project rules[ \t]*\r?$/im)[1] ?? '';
  return after.split(/^## /m)[0].replace(/<!--[\s\S]*?-->/g, '');
}

function routingAnswers(rules) {
  const line = /^\s*[-*]\s*routing\s*:\s*(\w+)\s*(->|→|stays\b)\s*(?:crew\s*:\s*)?([\w-]+)/gim;
  return [...rules.matchAll(line)].map(([, kind, how, agent]) => ({ kind: kind.toLowerCase(), stays: /stays/i.test(how), agent: agent.toLowerCase() }));
}

/** One result per agent that had a unit: the one that closed it, and any earlier one that failed it. */
function perAgent(records) {
  return records.flatMap((r) => [{ ...r, agent: agentName(r.agent) },
    ...(r.earlier || []).map((e) => ({ ...r, ...e, agent: agentName(e.agent), result: 'failed', earlier: undefined }))]);
}

/** The newest 20 results of every agent and kind, oldest first: older ones no longer give advice. */
function groups(records) {
  const found = new Map();
  for (const r of perAgent(records).sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    const key = `${r.agent} ${r.kind}`;
    if (!found.has(key)) found.set(key, { agent: r.agent, kind: r.kind, list: [] });
    found.get(key).list.push(r);
  }
  return [...found.values()].map((g) => ({ ...g, list: g.list.slice(-WINDOW) }));
}

/** Results that say something about the agent: not unproven, and not a block no check had a part in. */
const rated = (r) => r.result !== 'unproven' && !(r.result === 'blocked' && !r.failedChecks);

/**
 * After an accepted "kind -> agent" line, only that agent's new results count: those newer than the last unit
 * of the kind that it had no part in.
 */
function sinceMoved(found, kind, agent) {
  const other = found.filter((g) => g.kind === kind && g.agent !== agent).flatMap((g) => g.list)
    .filter((r) => agentName(r.agent) !== agent && !r.earlier?.some((e) => agentName(e.agent) === agent) && r.result !== 'failed');
  const last = other.map((r) => String(r.at)).sort().at(-1) ?? '';
  return (found.find((g) => g.kind === kind && g.agent === agent)?.list ?? []).filter((r) => String(r.at) > last);
}

function routing(found, answers) {
  const out = [];
  for (const { agent, kind, list: all } of found) {
    const moved = answers.filter((a) => a.kind === kind && !a.stays).at(-1);
    if (!agent || (moved && moved.agent !== agent)) continue;
    const list = (moved ? sinceMoved(found, kind, agent) : all).filter(rated);
    if (list.length < MIN_UNITS || answers.some((a) => a.kind === kind && a.stays && a.agent === agent)) continue;
    const bad = list.filter((r) => !firstTry(r)).length;
    if (bad / list.length >= BAD_SHARE) {
      const next = LADDER.includes(agent) ? LADDER[LADDER.indexOf(agent) + 1] ?? null : null;
      out.push(`${agent} needed a retry or got blocked on ${bad} of ${list.length} ${kind} tasks: `
        + (next ? `give ${kind} tasks to ${next} instead?` : `split ${kind} tasks for ${agent} into smaller ones?`));
    } else if (!moved && !bad && agent === 'crew-arch' && CHEAPER_OK.includes(kind)) {
      out.push(`crew-arch passed all ${list.length} ${kind} tasks on the first check: try one on crew-dev?`);
    }
  }
  return out;
}

function commands(found, rules) {
  const units = new Set(), failed = new Map();
  for (const r of found.flatMap((g) => g.list)) {
    const unit = JSON.stringify([r.plan, r.unit]);
    units.add(unit);
    for (const cmd of Array.isArray(r.failedCommands) ? r.failedCommands : []) {
      if (!failed.has(cmd)) failed.set(cmd, new Set());
      failed.get(cmd).add(unit);
    }
  }
  return [...failed].map(([cmd, set]) => [cmd, set.size])
    .filter(([cmd, n]) => n >= SAME_COMMAND && !rules.includes(`\`${oneLine(cmd)}\``))
    .sort((a, b) => b[1] - a[1])
    .map(([cmd, n]) => `The command \`${oneLine(cmd)}\` failed in ${n} of ${units.size} tasks: add a project rule about it?`);
}

const words = (text) => new Set(text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []);

function tidyUp(records, lessons, rules) {
  const answer = (line) => plain(line).replace(/^[-*] /, '').replace(/^(keep lessons?) ?: ?/, '$1: ');
  const kept = new Set(rules.split('\n').map(answer));
  const keeps = (line) => kept.has(answer(line));
  const open = lessons.filter((l) => !keeps(`keep lesson: ${l.text}`));
  const out = [];
  for (const [i, a] of open.entries()) {
    const own = words(a.text);
    const twin = open.slice(i + 1).find((b) => {
      if (a.kind && b.kind && a.kind !== b.kind) return false;
      const other = words(b.text);
      return [...own].filter((w) => other.has(w)).length >= SHARED_WORDS * Math.max(own.size, other.size, 1);
    });
    if (twin) out.push(`These two lessons say almost the same: "${a.text}" and "${twin.text}": merge them?`);
  }
  // Lessons carry no date: "later units" are the newest ones of the kind.
  for (const kind of new Set(lessons.map((l) => l.kind).filter(Boolean))) {
    const last = records.filter((r) => r.kind === kind && r.result !== 'unproven')
      .sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-STALE_AFTER);
    if (last.length < STALE_AFTER || !last.every((r) => firstTry(r) && !r.earlier) || keeps(`keep lessons: ${kind}`)) continue;
    const n = lessons.filter((l) => l.kind === kind).length;
    out.push(`The last ${STALE_AFTER} ${kind} tasks all passed on the first check: remove or merge your ${n} ${kind} lesson${n > 1 ? 's' : ''}?`);
  }
  return out;
}

/** At most 12 lines of plain sentences; `kind` narrows to one kind of work. */
export function suggestions(root, kind) {
  const history = readHistory(root);
  const records = history.records.filter((r) => !kind || r.kind === kind);
  const lessons = (readLessons(root) || []).filter((l) => !kind || l.kind === kind);
  const rules = projectRules(root);
  const found = groups(records);
  const most = Math.max(0, ...found.filter((g) => g.agent).map((g) => g.list.filter(rated).length));
  const main = [...routing(found, routingAnswers(rules)), ...commands(found, rules), ...tidyUp(records, lessons, rules)];
  if (most < MIN_UNITS) main.unshift(`not enough data yet (${most} of ${MIN_UNITS})`);
  else if (!main.length) main.push(`nothing to change: ${records.length} tasks looked at`);
  const notes = [];
  const unproven = records.filter((r) => r.result === 'unproven').length;
  if (unproven) notes.push(`${unproven} unproven result${unproven > 1 ? 's were' : ' was'} left out of the counts.`);
  const outside = records.filter((r) => r.result === 'blocked' && !r.failedChecks).length;
  if (outside) notes.push(`${outside} blocked result${outside > 1 ? 's' : ''} without a failed check ${outside > 1 ? 'were' : 'was'} left out of the rates.`);
  if (history.skipped) notes.push(`${history.skipped} unreadable history line${history.skipped > 1 ? 's were' : ' was'} skipped.`);
  const room = MAX_LINES - notes.length;
  const shown = main.length > room ? [...main.slice(0, room - 1), `(${main.length - room + 1} more not shown)`] : main;
  return [...shown, ...notes];
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const [flag, kind, ...rest] = process.argv.slice(2);
  if (flag !== undefined && (flag !== '--kind' || !kind || rest.length)) {
    console.error('crew-learn: usage: crew-learn.mjs [--kind x]');
    process.exitCode = 1;
  } else {
    try { console.log(suggestions(projectRoot(), kind?.toLowerCase()).join('\n')); } catch (e) {
      console.error(`crew-learn: ${e.message}`);
      process.exitCode = 1;
    }
  }
}
