#!/usr/bin/env node
// Local page to watch background agents: status, model, tokens, last steps, plus the plan board.
//   node ${CLAUDE_PLUGIN_ROOT}/monitor/agent-monitor-server.mjs  (run from your project folder) [--port 4790] [--hours 24] [--plan plans/<dir>/plan.md] [--only-this-project]
// Shows sessions and agents of every Claude Code project on this machine; the plan board reads the current project.
// Read-only, binds to 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { agentActions, agentDetail, listAgents, planPhases, projectDirFor } from './agent-monitor-data.mjs';
import { listSessions } from './agent-monitor-sessions.mjs';
import { scanUsage, usageShares } from './agent-monitor-usage-share.mjs';
import { findRuns } from './agent-monitor-runs.mjs';
import { buildActivity } from './agent-monitor-activity.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = process.env.AGENT_CREW_PROJECT || process.cwd();
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const port = Number(arg('port', 4790));
const hours = Number(arg('hours', 24));
const projectDir = projectDirFor(repo);
const PROJECTS = path.join(os.homedir(), '.claude', 'projects');
const onlyThis = process.argv.includes('--only-this-project');

/** Project folders to scan: all of ~/.claude/projects, or just this repo's with --only-this-project. */
const projectDirs = () => (onlyThis || !fs.existsSync(PROJECTS) ? [projectDir]
  : fs.readdirSync(PROJECTS).map((d) => path.join(PROJECTS, d)).filter((d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } }));
/** Readable project name: last folder of the session's cwd, else the tail of Claude's dashed folder name. */
const nameOf = (cwd, dir) => (cwd ? path.basename(cwd) : path.basename(dir).split('-').filter(Boolean).pop() || '?');

/** Sessions and agents of all scanned projects, each tagged with `project` (and `home` = this repo). */
function collect() {
  const sessions = [], agents = [];
  for (const dir of projectDirs()) {
    const ss = listSessions(dir, hours * 60), byId = new Map();
    for (const s of ss) { const project = nameOf(s.cwd, dir); byId.set(s.id, project); sessions.push({ ...s, project, home: dir === projectDir }); }
    for (const a of listAgents(dir, hours)) agents.push({ ...a, project: byId.get(a.session) || nameOf('', dir), home: dir === projectDir });
  }
  sessions.sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
  agents.sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
  return { sessions, agents };
}

/** Newest plan.md under plans/ unless --plan is given. */
function currentPlan() {
  const given = arg('plan');
  if (given) return path.resolve(repo, given);
  const plans = path.join(repo, 'plans');
  if (!fs.existsSync(plans)) return null;
  const dirs = fs.readdirSync(plans).filter((d) => fs.existsSync(path.join(plans, d, 'plan.md')));
  dirs.sort((a, b) => fs.statSync(path.join(plans, b, 'plan.md')).mtimeMs - fs.statSync(path.join(plans, a, 'plan.md')).mtimeMs);
  return dirs[0] ? path.join(plans, dirs[0], 'plan.md') : null;
}

const STATIC = { '/monitor.css': 'text/css', '/monitor.js': 'text/javascript', '/monitor-sessions.js': 'text/javascript', '/monitor-i18n.js': 'text/javascript',
  '/monitor-org-chart.js': 'text/javascript', '/monitor-report-drawer.js': 'text/javascript', '/monitor-org-chart.css': 'text/css',
  '/monitor-side-panels.js': 'text/javascript', '/monitor-agent-lanes.js': 'text/javascript', '/monitor-layout.css': 'text/css',
  '/monitor-run-report.js': 'text/javascript', '/monitor-agent-log.js': 'text/javascript', '/monitor-run-report.css': 'text/css',
  '/monitor-simple-view.js': 'text/javascript', '/monitor-simple-view.css': 'text/css',
  '/monitor-board-motion.js': 'text/javascript', '/monitor-ops-grid.js': 'text/javascript', '/monitor-ops.js': 'text/javascript', '/monitor-ops.css': 'text/css' };

// The page shows full briefs, so only a browser that asked for this machine by name is answered (DNS rebinding).
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/i;
const sendJson = (res, status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));

function state() {
  const plan = currentPlan(), given = arg('plan');
  const { sessions, agents } = collect();
  const { runs, runId } = findRuns({ roots: [repo, ...sessions.map((x) => x.cwd)], agents, planArg: given && plan });
  const now = Date.now();
  return {
    sessions, usage: usageShares(sessions.map((x) => x.id)),
    now: new Date(now).toISOString(),
    plan: plan ? path.relative(repo, plan) : null,
    phases: planPhases(plan),
    runs, runId,
    agents,
    activity: buildActivity(agents.map((a) => ({ id: a.id, session: a.session, status: a.status, actions: agentActions(a.id) })), { now, hours }),
  };
}

/** Only ids found by the transcript scan resolve; a request never becomes a file path. */
function detail(id) {
  return agentDetail(id) || (collect(), agentDetail(id));
}

http.createServer((req, res) => {
  try {
    if (!LOCAL_HOST.test(req.headers.host || '')) { res.writeHead(403).end(); return; }
    if (req.method !== 'GET') { res.writeHead(405, { allow: 'GET' }).end(); return; }
    if (req.url.startsWith('/api/state')) { sendJson(res, 200, state()); return; }
    if (req.url.startsWith('/api/agent?')) {
      const found = detail(new URL(req.url, 'http://localhost').searchParams.get('id'));
      sendJson(res, found ? 200 : 404, found || { error: 'unknown agent' });
      return;
    }
    const url = req.url.split('?')[0];
    if (STATIC[url]) {
      res.writeHead(200, { 'content-type': STATIC[url] }).end(fs.readFileSync(path.join(here, url.slice(1))));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fs.readFileSync(path.join(here, 'agent-monitor-page.html')));
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain' }).end(String(err?.stack || err));
  }
}).listen(port, '127.0.0.1', () => {
  // Per-session usage share: first scan reads this week's transcripts, later scans only appended bytes.
  const scan = () => scanUsage().catch((e) => console.error('usage scan:', e.message));
  scan(); setInterval(scan, 20_000);
  console.log(`agent monitor: http://localhost:${port}  (${onlyThis ? 'project ' + projectDir : 'all projects in ' + PROJECTS}, last ${hours}h)`);
});
