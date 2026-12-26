// Per-agent-type estimate from finished agents: median re-read tokens and tool calls, always with n and scope.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listAgents, projectDirFor } from './agent-monitor-data.mjs';
import { bareAgent } from './run-sheet-checks.mjs';

const MAX_AGE_MS = 30 * 24 * 3600_000, MAX_FILES = 150, MIN_SAMPLE = 5;
const entries = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

/** Finished agents among the newest MAX_FILES transcripts of these project folders (last 30 days). */
function finishedAgents(projectDirs) {
  const now = Date.now();
  const files = [];
  for (const dir of projectDirs) {
    for (const session of entries(dir)) {
      for (const f of entries(path.join(dir, session, 'subagents'))) {
        if (!f.endsWith('.jsonl')) continue;
        let mtimeMs;
        try { ({ mtimeMs } = fs.statSync(path.join(dir, session, 'subagents', f))); } catch { continue; }
        if (now - mtimeMs <= MAX_AGE_MS) files.push({ dir, mtimeMs, key: `${session}/${f.slice(6, -6)}` });
      }
    }
  }
  const kept = files.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, MAX_FILES);
  return [...new Set(kept.map((f) => f.dir))].flatMap((dir) => {
    const own = kept.filter((f) => f.dir === dir);
    const hours = (now - own.at(-1).mtimeMs + 60_000) / 3600_000; // only parse back to the oldest kept file
    const keys = new Set(own.map((f) => f.key));
    return listAgents(dir, hours).filter((a) => a.status === 'finished' && keys.has(`${a.session}/${a.id}`));
  });
}

const median = (values) => {
  const s = [...values].sort((a, b) => a - b), mid = s.length >> 1;
  return Math.round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
};

/** Returns estimate(agentName) -> { readTokens, toolCalls, n, scope } | null. */
export function estimator(root) {
  const projects = path.join(os.homedir(), '.claude', 'projects');
  const pools = [
    ['this project', () => finishedAgents([projectDirFor(root)])],
    ['all projects', () => finishedAgents(entries(projects).map((d) => path.join(projects, d)))],
  ];
  const loaded = [];
  return (agent) => {
    for (const [i, [scope, load]] of pools.entries()) {
      const found = (loaded[i] ??= load()).filter((a) => bareAgent(a.agentType) === bareAgent(agent));
      if (found.length >= MIN_SAMPLE) {
        return { readTokens: median(found.map((a) => a.readTokens)), toolCalls: median(found.map((a) => a.toolCalls)), n: found.length, scope };
      }
    }
    return null;
  };
}
