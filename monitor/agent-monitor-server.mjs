#!/usr/bin/env node
// Local page to watch background agents: status, model, tokens, last steps, plus the plan board.
//   node ${CLAUDE_PLUGIN_ROOT}/monitor/agent-monitor-server.mjs  (run from your project folder) [--port 4790] [--hours 24] [--plan plans/<dir>/plan.md]
// Read-only, binds to 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listAgents, planPhases, projectDirFor } from './agent-monitor-data.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = process.env.AGENT_CREW_PROJECT || process.cwd();
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const port = Number(arg('port', 4790));
const hours = Number(arg('hours', 24));
const projectDir = projectDirFor(repo);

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

const STATIC = { '/monitor.css': 'text/css', '/monitor.js': 'text/javascript' };

http.createServer((req, res) => {
  try {
    if (req.url.startsWith('/api/state')) {
      const plan = currentPlan();
      const body = JSON.stringify({
        now: new Date().toISOString(),
        plan: plan ? path.relative(repo, plan) : null,
        phases: planPhases(plan),
        agents: listAgents(projectDir, hours),
      });
      res.writeHead(200, { 'content-type': 'application/json' }).end(body);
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
  console.log(`agent monitor: http://localhost:${port}  (project ${projectDir}, last ${hours}h)`);
});
