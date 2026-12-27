// The dashboard server end to end: a fake HOME with two projects, the real server on a free port, HTTP checks.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { tempDir, dashed, writeAgent, writeSession, toolCall, finalText, freePort, MONITOR } from './helpers/fixture.mjs';

const servers = [];
let home, repo;

/** Start the server with extra flags; resolves with its base URL once it prints its banner. */
async function start(flags = []) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(MONITOR, 'agent-monitor-server.mjs'), '--port', String(port), ...flags], {
    env: { ...process.env, HOME: home, TMPDIR: home, AGENT_CREW_PROJECT: repo }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  servers.push(child);
  await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; if (out.includes('agent monitor:')) resolve(); });
    child.stderr.on('data', (d) => { out += d; });
    child.once('exit', (code) => reject(new Error(`server exited ${code}: ${out}`)));
    setTimeout(() => reject(new Error('server did not start: ' + out)), 8000);
  });
  return `http://127.0.0.1:${port}`;
}
const json = async (url) => (await fetch(url)).json();

before(() => {
  home = tempDir();
  repo = path.join(home, 'work', 'shop-web');
  fs.mkdirSync(path.join(repo, 'plans', '261201-checkout'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'plans', '261201-checkout', 'plan.md'),
    '| # | Phase | Status |\n|---|---|---|\n| 1 | Order API | completed |\n| 2 | Checkout page | in-progress |\n');
  const projects = path.join(home, '.claude', 'projects');
  const shop = path.join(projects, dashed(repo)), docs = path.join(projects, dashed('/elsewhere/docs-site'));
  writeSession(shop, 'S1', { title: 'Checkout and payments', prompt: 'build checkout', cwd: repo }, 2);
  writeAgent(shop, 'S1', 'a1', { description: 'Order API', agentType: 'crew:crew-dev' }, [toolCall('x', 'Edit', { file_path: 'a.ts' }, 9), finalText('done', 8)], 8);
  writeSession(docs, 'D1', { title: 'Docs search', prompt: 'add search', cwd: '/elsewhere/docs-site' }, 4);
  writeAgent(docs, 'D1', 'b1', { description: 'Search box', agentType: 'crew:crew-dev' }, [finalText('done', 6)], 6);
});

after(() => servers.forEach((s) => s.kill()));

test('GET /api/state returns sessions and agents of every project, tagged by project name', async () => {
  const st = await json(`${await start()}/api/state`);
  assert.deepEqual(st.sessions.map((s) => `${s.project}:${s.title}`).sort(), ['docs-site:Docs search', 'shop-web:Checkout and payments']);
  assert.deepEqual(st.agents.map((a) => `${a.project}:${a.description}`).sort(), ['docs-site:Search box', 'shop-web:Order API']);
  assert.ok(st.agents.find((a) => a.id === 'a1').home, 'agents of the started-in project are marked home');
  assert.ok(!Number.isNaN(Date.parse(st.now)));
});

test('the plan queue reads the newest plans/*/plan.md of the current project', async () => {
  const st = await json(`${await start()}/api/state`);
  assert.equal(st.plan, path.join('plans', '261201-checkout', 'plan.md'));
  assert.deepEqual(st.phases.map((p) => p.status), ['completed', 'in-progress']);
});

test('--only-this-project limits the state to the current project', async () => {
  const st = await json(`${await start(['--only-this-project'])}/api/state`);
  assert.deepEqual([...new Set([...st.sessions, ...st.agents].map((x) => x.project))], ['shop-web']);
});

test('--hours narrows the window', async () => {
  const st = await json(`${await start(['--hours', '0.1'])}/api/state`); // 6 minutes
  assert.deepEqual(st.agents.map((a) => a.id), []);
  assert.deepEqual(st.sessions.map((s) => s.id).sort(), ['D1', 'S1']);
});

test('every script and stylesheet the page references is served with the right type', async () => {
  const base = await start();
  const page = await (await fetch(base)).text();
  const assets = [...page.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(assets.length >= 9, 'page lists its assets');
  assert.ok(assets.includes('/monitor-i18n.js'));
  for (const a of assets) {
    const r = await fetch(base + a);
    assert.equal(r.status, 200, a);
    assert.match(r.headers.get('content-type'), a.endsWith('.css') ? /text\/css/ : /javascript/, a);
    assert.equal(await r.text(), fs.readFileSync(path.join(MONITOR, a.slice(1)), 'utf8'), a);
  }
});

test('unknown paths fall back to the page, and files outside the whitelist are never served', async () => {
  const base = await start();
  for (const p of ['/anything', '/agent-monitor-server.mjs', '/../package.json', '/%2e%2e/README.md']) {
    const r = await fetch(base + p);
    assert.equal(r.status, 200, p);
    assert.match(await r.text(), /<title>Agent Dashboard<\/title>/, p);
  }
});

test('the server listens on 127.0.0.1 only', () => {
  const src = fs.readFileSync(path.join(MONITOR, 'agent-monitor-server.mjs'), 'utf8');
  assert.match(src, /\.listen\(port, '127\.0\.0\.1'/);
});

test('GET /api/state lists run sheets with units and steps, without briefs, reports or actions', async () => {
  const st = await json(`${await start()}/api/state`);
  assert.equal(st.runs.length, 1);
  assert.equal(st.runId, st.runs[0].id);
  assert.deepEqual(st.runs[0].units.map((u) => u.name), ['Order API', 'Checkout page']);
  for (const a of st.agents) for (const k of ['brief', 'report', 'actions']) assert.ok(!(k in a), k);
});

test('GET /api/agent returns one scanned agent, 404 for any other id', async () => {
  const base = await start();
  const a = await json(`${base}/api/agent?id=a1`);
  assert.equal(a.id, 'a1');
  assert.ok(Array.isArray(a.actions) && 'brief' in a && 'report' in a);
  for (const id of ['nope', '..%2F..%2Fpackage.json', '']) assert.equal((await fetch(`${base}/api/agent?id=${id}`)).status, 404, id);
});

test('only localhost hosts and GET are accepted', async () => {
  const url = new URL(await start());
  const status = (headers, method = 'GET') => new Promise((resolve, reject) => {
    http.request({ host: url.hostname, port: url.port, path: '/api/state', method, headers }, (r) => { r.resume(); resolve(r.statusCode); })
      .on('error', reject).end();
  });
  assert.equal(await status({ host: `localhost:${url.port}` }), 200);
  assert.equal(await status({ host: `127.0.0.1:${url.port}` }), 200);
  assert.equal(await status({ host: 'evil.example' }), 403);
  assert.equal(await status({ host: `localhost.evil.example:${url.port}` }), 403);
  assert.equal(await status({}, 'POST'), 405);
});

test('GET /api/state carries activity: one cell per action, without targets', async () => {
  const st = await json(`${await start()}/api/state`);
  assert.deepEqual(st.activity.agents, ['a1']);
  assert.deepEqual(st.activity.cells.map(([i, , state, kind]) => [i, state, kind]), [[0, 3, 'edit']]); // no result, agent finished
  assert.equal(st.activity.step, 120_000);
  assert.deepEqual(Object.keys(st.activity.buckets), ['S1']);
  assert.doesNotMatch(JSON.stringify(st.activity), /a\.ts/);
});

test('the page has the ops section above the shell, without the parts it replaces', () => {
  const read = (f) => fs.readFileSync(path.join(MONITOR, f), 'utf8');
  const page = read('agent-monitor-page.html');
  assert.match(page, /<section class="ops" id="ops"><\/section>\s*<div class="shell">/);
  for (const id of ['nav', 'tiles', 'done', 'agents']) assert.doesNotMatch(page, new RegExp(`id="${id}"`), id);
  const at = (f) => page.indexOf(`src="/${f}"`);
  assert.ok(at('monitor-ops-grid.js') > 0 && at('monitor-ops-grid.js') < at('monitor-ops.js'));
  assert.ok(at('monitor-board-motion.js') > 0 && at('monitor-board-motion.js') < at('monitor-simple-view.js'));
  assert.match(page, /href="\/monitor-ops\.css"/);
  assert.match(read('monitor.js'), /renderShell\([^]*renderOps\(last, scoped, t0, hours\)/);
});

test('shared styles take every colour from the variables and have no gradients or glows', () => {
  for (const f of ['monitor.css', 'monitor-layout.css', 'monitor-org-chart.css', 'monitor-run-report.css']) {
    const css = fs.readFileSync(path.join(MONITOR, f), 'utf8').replace(/:root\s*\{[^}]*\}/, '');
    assert.deepEqual(css.match(/#[0-9a-f]{3,8}\b|gradient\(|drop-shadow|rgba?\(/gi) || [], [], f);
  }
});

test('the page scripts draw the Details view from a real state without errors', async () => {
  const base = await start();
  const st = await json(`${base}/api/state`);
  const page = await (await fetch(base)).text();
  const made = new Map();
  const el = () => ({ addEventListener() {}, setAttribute() {}, scrollIntoView() {}, querySelector: () => null, querySelectorAll: () => [],
    classList: { toggle() {}, contains: () => false }, dataset: {}, style: {}, innerHTML: '', textContent: '', value: '6' });
  const byId = (id) => made.get(id) || made.set(id, el()).get(id);
  const ctx = vm.createContext({ location: { search: '?view=full' }, URLSearchParams, localStorage: { getItem: () => null, setItem() {} },
    document: { getElementById: byId, body: el(), documentElement: {}, querySelectorAll: () => [], querySelector: () => null, addEventListener() {} },
    window: { addEventListener() {} }, addEventListener() {}, setTimeout, clearTimeout, state: st });
  const src = [...page.matchAll(/<script src="\/([^"]+)"/g)].map((m) => fs.readFileSync(path.join(MONITOR, m[1]), 'utf8')).join('\n');
  vm.runInContext(src, ctx);
  vm.runInContext('last = state; render()', ctx);
  for (const id of ['crews', 'detail', 'feed', 'org']) assert.ok(byId(id).innerHTML.length > 0, id);
});
