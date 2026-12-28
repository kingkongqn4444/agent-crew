// Reads Claude Code subagent transcripts (~/.claude/projects/<project>/<session>/subagents/agent-*.jsonl + .meta.json)
// and turns each into a status summary for the monitor page (parsing: transcript-parse.mjs). Read-only; caches by file mtime.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { wasteWarnings } from './agent-monitor-waste.mjs';
import { parseTranscript } from './transcript-parse.mjs';
import { killNoticeAt } from './agent-monitor-sessions.mjs';

const PROJECTS = path.join(os.homedir(), '.claude', 'projects');
export const QUIET_AFTER_MS = 10 * 60_000;
const NOTICE_SLACK_MS = 5_000; // the agent's last row may be flushed just after the parent logs the kill
const cache = new Map(); // file -> { key, parsed }
const known = new Map(); // agent id -> file, filled by the scan; agentDetail accepts nothing else

/** Project folder name Claude Code uses for a cwd (slashes -> dashes). */
export function projectDirFor(cwd) {
  return path.join(PROJECTS, cwd.replace(/[^A-Za-z0-9]/g, '-'));
}

function read(file, metaFile) {
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch {}
  const rows = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line) try { rows.push(JSON.parse(line)); } catch { /* torn line */ }
  }
  const parsed = parseTranscript(rows, meta);
  if (!parsed.startedAt) throw new Error('no readable rows yet'); // empty or fully broken file: skip it this tick
  return { meta, parsed };
}

/** Parsed transcript + meta, re-read only when either file changes. Nothing time-dependent is stored here. */
function load(file) {
  const metaFile = file.replace(/\.jsonl$/, '.meta.json');
  const { mtimeMs } = fs.statSync(file);
  let metaMtime = 0;
  try { metaMtime = fs.statSync(metaFile).mtimeMs; } catch {}
  const key = `${mtimeMs}:${metaMtime}`;
  const hit = cache.get(file);
  if (hit?.key === key) {
    if (hit.error) throw hit.error;
    return { ...hit, mtimeMs };
  }
  let entry;
  try {
    entry = { key, ...read(file, metaFile) };
  } catch (error) {
    cache.set(file, { key, error }); // a bad file is not parsed again until it changes
    throw error;
  }
  cache.set(file, entry);
  return { ...entry, mtimeMs };
}

/** stopped (parent says killed/failed) > finished > running (written < 10 min ago) > quiet. */
function statusOf(id, meta, parsed, quietMs) {
  const killedAt = killNoticeAt(meta.toolUseId, id);
  if (killedAt != null && !(Date.parse(parsed.lastAt) > killedAt + NOTICE_SLACK_MS)) return 'stopped';
  if (parsed.finished) return 'finished';
  return quietMs < QUIET_AFTER_MS ? 'running' : 'quiet';
}

function summarize(file) {
  const { meta, parsed: p, mtimeMs } = load(file);
  const id = path.basename(file).replace(/^agent-|\.jsonl$/g, '');
  const quietMs = Math.max(0, Date.now() - mtimeMs);
  const status = statusOf(id, meta, p, quietMs);
  const open = status !== 'finished';
  return {
    id,
    session: path.basename(path.dirname(path.dirname(file))),
    description: meta.description || '(no description)',
    agentType: meta.agentType || '',
    model: p.model, startedAt: p.startedAt, lastAt: p.lastAt, toolUseId: meta.toolUseId || null, depth: meta.spawnDepth || 1, spawned: p.spawned,
    status, quietMs: open ? quietMs : null, pendingTool: open ? p.pendingTool : null,
    toolCalls: p.toolCalls, outTokens: p.outTokens, readTokens: p.readTokens, context: p.context, peakContext: p.peakContext,
    warnings: wasteWarnings({ peakContext: p.peakContext, toolCalls: p.toolCalls, lastText: p.lastText, acc: p.acc }),
    lastText: p.lastText.slice(0, 4000),
    steps: p.steps.slice(-25).reverse(),
    progress: p.progress, marks: p.marks, runRef: p.runRef, reviewRef: p.reviewRef, verdict: p.verdict, lastAction: p.actions[p.actions.length - 1] || null,
  };
}

/** Summary plus brief, final report and every action of one agent seen by listAgents; null for any other id. */
export function agentDetail(id) {
  const file = known.get(id);
  if (!file) return null;
  try {
    const summary = summarize(file);
    const { brief, report, actions } = load(file).parsed;
    return { ...summary, brief, report, actions };
  } catch { return null; }
}

/** Parsed actions of one agent seen by listAgents, from the same cache (an unchanged file is not parsed again). */
export function agentActions(id) {
  try { return load(known.get(id)).parsed.actions; } catch { return []; }
}

/** All agents of the project's sessions touched within `sinceHours`, newest first. */
export function listAgents(projectDir, sinceHours = 24) {
  const cutoff = Date.now() - sinceHours * 3600_000;
  const out = [];
  for (const session of fs.existsSync(projectDir) ? fs.readdirSync(projectDir) : []) {
    const dir = path.join(projectDir, session, 'subagents');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.jsonl')) continue;
      const file = path.join(dir, f);
      if (fs.statSync(file).mtimeMs < cutoff) continue;
      try {
        const summary = summarize(file);
        known.set(summary.id, file);
        out.push(summary);
      } catch { /* half-written file: skip this tick */ }
    }
  }
  return out.sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
}

/** Phase table rows (number | name | status) from a plan.md, for the board strip. */
export function planPhases(planFile) {
  if (!planFile || !fs.existsSync(planFile)) return [];
  return fs.readFileSync(planFile, 'utf8').split('\n')
    .map((l) => l.match(/^\|\s*(\d+)\s*\|\s*([^|]+?)\s*\|\s*(pending|in-progress|completed|blocked)\s*\|/))
    .filter(Boolean).map(([, n, name, status]) => ({ n: Number(n), name, status }));
}
