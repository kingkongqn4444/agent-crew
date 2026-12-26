// Reading Claude Code transcripts: subagents (listAgents), main sessions (listSessions), plan tables (planPhases).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir, dashed, writeAgent, writeSession, toolCall, toolResult, finalText, age } from './helpers/fixture.mjs';

let home, proj, listAgents, planPhases, projectDirFor, listSessions;

before(async () => {
  home = tempDir(); process.env.HOME = home; // module constants read os.homedir() at import time
  ({ listAgents, planPhases, projectDirFor } = await import('../monitor/agent-monitor-data.mjs'));
  ({ listSessions } = await import('../monitor/agent-monitor-sessions.mjs'));
  proj = path.join(home, '.claude', 'projects', dashed('/work/shop-web'));
  const meta = (description, agentType = 'crew:crew-dev') => ({ description, agentType, model: 'claude-sonnet-5-5', toolUseId: null });
  writeAgent(proj, 'S1', 'done', meta('Order API'), [
    toolCall('a', 'Edit', { file_path: 'api/orders.ts' }, 30), toolResult('a', 'ok', 29),
    toolCall('b', 'Bash', { command: 'npm test', description: 'Run API tests' }, 28, 40_000), toolResult('b', 'pass', 27),
    finalText('## Done\nAll tests pass.', 26, 42_000),
  ], 26);
  writeAgent(proj, 'S1', 'cut', meta('Review diff', 'crew:crew-check'), [toolCall('c', 'Bash', { command: 'git diff' }, 20)], 20);
  writeAgent(proj, 'S1', 'live', { ...meta('Checkout page'), toolUseId: 'spawn-1' }, [toolCall('d', 'Read', { file_path: 'src/checkout.tsx' }, 1)]);
  writeAgent(proj, 'S1', 'boss', meta('Lead', 'crew:crew-arch'), [toolCall('spawn-1', 'Agent', { prompt: 'build checkout' }, 5), finalText('Spawned.', 4)], 4);
  writeAgent(proj, 'S2', 'old', meta('Ancient job'), [finalText('old', 60 * 30)], 60 * 30);
  writeAgent(proj, 'S1', 'heavy', meta('Heavy reader'), [toolCall('h', 'Read', { file_path: 'big.log' }, 15, 130_000), finalText('done', 14, 131_000)], 14);
  // half-written transcript: the last line is cut mid-write
  const half = writeAgent(proj, 'S1', 'half', meta('Half written'), [toolCall('e', 'Grep', { pattern: 'TODO' }, 8)], 8);
  fs.appendFileSync(half, '{"type":"assistant","mess'); age(half, 8);
  writeAgent(proj, 'S1', 'junk', meta('Garbage'), [], 7); fs.writeFileSync(path.join(proj, 'S1', 'subagents', 'agent-junk.jsonl'), '{not json\n'); // fully broken file
  writeSession(proj, 'S1', { title: 'Checkout and payments', prompt: 'build the checkout page', cwd: '/work/shop-web', end: true }, 3);
  writeSession(proj, 'S3', { title: 'Mid-turn work', prompt: 'run tests', cwd: '/work/shop-web', end: false }, 10);
  writeSession(proj, 'S4', { title: 'Long ago', prompt: 'x', cwd: '/work/shop-web' }, 60 * 5);
});

const byId = () => Object.fromEntries(listAgents(proj, 24).map((a) => [a.id, a]));

test('projectDirFor turns a cwd into Claude Code\'s dashed folder name under ~/.claude/projects', () => {
  assert.equal(projectDirFor('/work/shop-web'), proj);
});

test('listAgents returns agents touched in the window, newest first, skipping old files', () => {
  const list = listAgents(proj, 24);
  assert.deepEqual(list.map((a) => a.id).sort(), ['boss', 'cut', 'done', 'half', 'heavy', 'live']);
  const times = list.map((a) => a.lastAt);
  assert.deepEqual(times, [...times].sort().reverse());
});

test('status: finished on end_turn, quiet when cut off and silent, running when written in the last 10 min', () => {
  const a = byId();
  assert.equal(a.done.status, 'finished');
  assert.equal(a.cut.status, 'quiet');
  assert.equal(a.live.status, 'running');
});

test('summary carries meta, session, steps, tokens and the final report', () => {
  const a = byId().done;
  assert.equal(a.description, 'Order API');
  assert.equal(a.agentType, 'crew:crew-dev');
  assert.equal(a.session, 'S1');
  assert.equal(a.model, 'claude-sonnet-5-5');
  assert.equal(a.toolCalls, 2);
  assert.deepEqual(a.steps.map((s) => s.text), ['Bash: Run API tests', 'Edit: api/orders.ts']); // newest first, description preferred
  assert.equal(a.outTokens, 300);
  assert.equal(a.readTokens, 20_000 + 40_000 + 42_000);
  assert.equal(a.context, 42_000);
  assert.match(a.lastText, /All tests pass/);
});

test('parent/child link: the spawner lists the toolUseId the child carries', () => {
  const a = byId();
  assert.deepEqual(a.boss.spawned, ['spawn-1']);
  assert.equal(a.live.toolUseId, 'spawn-1');
});

test('waste warnings are attached to agents (context past 100K, no handoff)', () => {
  const a = byId();
  assert.deepEqual(a.heavy.warnings.map((w) => w.k), ['ctx']);
  assert.deepEqual(a.done.warnings, []);
});

test('a half-written last line is skipped; the rest of the transcript still counts', () => {
  const a = byId().half;
  assert.equal(a.toolCalls, 1);
  assert.equal(a.steps[0].text, 'Grep: TODO');
});

test('a transcript with no readable row is skipped, not shown as an empty agent', () => {
  assert.ok(!('junk' in byId()));
});

test('a short window drops agents last touched before it', () => {
  assert.deepEqual(listAgents(proj, 0.2).map((a) => a.id).sort(), ['boss', 'half', 'live']); // 12 minutes
});

test('listAgents on a missing folder returns an empty list', () => {
  assert.deepEqual(listAgents(path.join(home, 'nope'), 24), []);
});

test('listSessions reads title, prompt, cwd and model of recent main sessions', () => {
  const [s] = listSessions(proj, 30).filter((x) => x.id === 'S1');
  assert.equal(s.title, 'Checkout and payments');
  assert.equal(s.prompt, 'build the checkout page');
  assert.equal(s.cwd, '/work/shop-web');
  assert.equal(s.model, 'claude-opus-5-5');
  assert.equal(s.context, 30_000);
});

test('session status: waiting after end_turn, idle when quiet mid-turn, running when just written', () => {
  const s = Object.fromEntries(listSessions(proj, 30).map((x) => [x.id, x]));
  assert.equal(s.S1.status, 'waiting');
  assert.equal(s.S3.status, 'idle');
  const fresh = writeSession(proj, 'S5', { title: 'Now', prompt: 'go', cwd: '/work/shop-web', end: false }, 0);
  age(fresh, 0);
  assert.equal(listSessions(proj, 30).find((x) => x.id === 'S5').status, 'running');
});

test('listSessions respects the time window', () => {
  assert.ok(!listSessions(proj, 30).some((x) => x.id === 'S4'));
  assert.ok(listSessions(proj, 6 * 60).some((x) => x.id === 'S4'));
});

test('planPhases reads number | name | status rows and ignores everything else', () => {
  const plan = path.join(home, 'plan.md');
  fs.writeFileSync(plan, [
    '# Plan', '| # | Phase | Status | Effort |', '|---|---|---|---|',
    '| 1 | Payment state machine | completed | 2h |', '| 2 | Checkout page | in-progress | 3h |',
    '| 3 | Refund flow | blocked | 1h |', '| 4 | Release notes | pending | 1h |', '| 5 | Typo row | maybe | 1h |',
  ].join('\n'));
  assert.deepEqual(planPhases(plan), [
    { n: 1, name: 'Payment state machine', status: 'completed' }, { n: 2, name: 'Checkout page', status: 'in-progress' },
    { n: 3, name: 'Refund flow', status: 'blocked' }, { n: 4, name: 'Release notes', status: 'pending' },
  ]);
  assert.deepEqual(planPhases(path.join(home, 'missing.md')), []);
  assert.deepEqual(planPhases(null), []);
});
