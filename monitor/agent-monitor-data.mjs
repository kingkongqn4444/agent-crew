// Reads Claude Code subagent transcripts (~/.claude/projects/<project>/<session>/subagents/agent-*.jsonl + .meta.json)
// and turns each into a small status summary for the monitor page. Read-only; caches by file mtime.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { scanToolResults, wasteWarnings } from './agent-monitor-waste.mjs';

const PROJECTS = path.join(os.homedir(), '.claude', 'projects');
const RUNNING_IF_TOUCHED_MS = 90_000;
const cache = new Map(); // file -> { mtimeMs, summary }

/** Project folder name Claude Code uses for a cwd (slashes -> dashes). */
export function projectDirFor(cwd) {
  return path.join(PROJECTS, cwd.replace(/[^A-Za-z0-9]/g, '-'));
}

/** One line describing what a tool call did, e.g. "Bash: Run tests" or "Edit: src/x.ts". */
function describeTool(name, input = {}) {
  const pick = input.description || input.file_path || input.path || input.pattern || input.command || input.prompt
    || input.query || input.url || input.to || Object.values(input).find((v) => typeof v === 'string') || '';
  return `${name}: ${String(pick).replace(/\s+/g, ' ').slice(0, 140)}`;
}

function summarize(file, meta) {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const steps = [];
  const toolNames = new Map(), acc = { bigResults: 0, worstLen: 0, worstTool: '', bigImages: 0 };
  let peakContext = 0;
  let outTokens = 0, readTokens = 0, context = 0, model = meta.model || '', startedAt = null, lastAt = null, lastText = '', spawned = [], endedClean = false, handedBack = false;
  for (const line of lines) {
    let row; try { row = JSON.parse(line); } catch { continue; }
    if (row.timestamp) { startedAt ??= row.timestamp; lastAt = row.timestamp; }
    const msg = row.message;
    if (msg && row.type === 'user' && Array.isArray(msg.content)) scanToolResults(msg.content, toolNames, acc);
    if (!msg || row.type !== 'assistant') continue;
    model = msg.model || model;
    const u = msg.usage || {};
    outTokens += u.output_tokens || 0;
    readTokens += (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.input_tokens || 0);
    context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
    peakContext = Math.max(peakContext, context);
    const parts = Array.isArray(msg.content) ? msg.content : [];
    const tools = parts.filter((c) => c.type === 'tool_use');
    for (const t of tools) {
      steps.push({ at: row.timestamp, text: describeTool(t.name, t.input) });
      toolNames.set(t.id, t.name);
      if (t.name === 'Agent' || t.name === 'Task') spawned.push(t.id);
      if (t.name === 'SubagentHandback') handedBack = true; // the agent delivered its final report
    }
    const text = parts.filter((c) => c.type === 'text').map((c) => c.text).join(' ').trim();
    if (text) lastText = text;
    endedClean = tools.length === 0 && msg.stop_reason === 'end_turn';
  }
  if (!startedAt) throw new Error('no readable rows yet'); // empty or fully broken file: skip it this tick
  const mtimeMs = fs.statSync(file).mtimeMs;
  const live = Date.now() - mtimeMs < RUNNING_IF_TOUCHED_MS;
  return {
    id: path.basename(file).replace(/^agent-|\.jsonl$/g, ''),
    description: meta.description || '(no description)',
    agentType: meta.agentType || '',
    model, startedAt, lastAt, toolUseId: meta.toolUseId || null, depth: meta.spawnDepth || 1, spawned,
    status: live ? 'running' : endedClean || handedBack ? 'finished' : 'stopped',
    toolCalls: steps.length, outTokens, readTokens, context, peakContext,
    warnings: wasteWarnings({ peakContext, toolCalls: steps.length, lastText, acc }),
    lastText: lastText.slice(0, 4000),
    steps: steps.slice(-25).reverse(),
  };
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
      const { mtimeMs } = fs.statSync(file);
      if (mtimeMs < cutoff) continue;
      const hit = cache.get(file);
      if (hit && hit.mtimeMs === mtimeMs) { out.push(hit.summary); continue; }
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch {}
      try {
        const summary = { ...summarize(file, meta), session };
        cache.set(file, { mtimeMs, summary });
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
