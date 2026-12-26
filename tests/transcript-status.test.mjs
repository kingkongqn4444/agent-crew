// Time- and parent-dependent agent states, and the on-demand detail of one agent.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir, dashed, writeAgent, writeJsonl, age, toolCall, toolResult, finalText, userText, killNotice } from './helpers/fixture.mjs';

let proj, listAgents, agentDetail, listSessions, pendingFile, fileOf = {};

before(async () => {
  const home = tempDir(); process.env.HOME = home;
  ({ listAgents, agentDetail } = await import('../monitor/agent-monitor-data.mjs'));
  ({ listSessions } = await import('../monitor/agent-monitor-sessions.mjs'));
  proj = path.join(home, '.claude', 'projects', dashed('/work/app'));
  const meta = (extra) => ({ description: 'job', agentType: 'crew:crew-dev', ...extra });
  const pending = [userText('Run: /w/plans/p/plan.md U1\ngo', 30), toolCall('b', 'Bash', { command: 'npm test' }, 20)];
  pendingFile = writeAgent(proj, 'S1', 'silent', meta(), pending, 20);
  writeAgent(proj, 'S1', 'killed', meta({ toolUseId: 'spawn-k' }), pending, 20);
  writeAgent(proj, 'S1', 'failed', meta({ toolUseId: 'spawn-f' }), pending, 20);
  writeAgent(proj, 'S1', 'revived', meta({ toolUseId: 'spawn-r' }), [...pending, userText('again', 2), toolCall('c', 'Read', { file_path: 'a' }, 1)], 1);
  writeAgent(proj, 'S1', 'resumed', meta({ finished: true }), [finalText('Done.', 9), userText('more', 2)], 2);
  fileOf.ended = writeAgent(proj, 'S1', 'ended', meta({ finished: true }), [toolCall('d', 'Read', { file_path: 'a' }, 30), toolResult('d', 'ok', 30), finalText('STEP 1/1 done: read it', 29)], 29);
  writeJsonl(path.join(proj, 'S1.jsonl'), [
    killNotice('killed', 'spawn-k', 19), killNotice('zzz', 'spawn-f', 19, 'failed'), killNotice('revived', 'spawn-r', 10),
  ]);
});

const byId = () => Object.fromEntries(listAgents(proj, 24).map((a) => [a.id, a]));

test('silent 20 minutes with a pending Bash is quiet, not stopped', () => {
  const a = byId().silent;
  assert.equal(a.status, 'quiet');
  assert.ok(a.quietMs >= 20 * 60_000);
  assert.equal(a.pendingTool.target, 'npm test');
  assert.equal(a.lastAction.kind, 'test');
  assert.deepEqual(a.runRef, { planPath: '/w/plans/p/plan.md', unit: 'U1' });
  assert.deepEqual(a.marks, []);
});

test('time is derived on every call, not frozen in the cache', () => {
  age(pendingFile, 9);
  assert.equal(byId().silent.status, 'running');
  const real = Date.now;
  Date.now = () => real() + 5 * 60_000;
  try { assert.equal(byId().silent.status, 'quiet'); } finally { Date.now = real; }
  age(pendingFile, 20);
});

test('stopped only when the parent transcript reports killed or failed, and nothing newer happened', () => {
  listSessions(proj, 30);
  const a = byId();
  assert.equal(a.killed.status, 'stopped');
  assert.equal(a.failed.status, 'stopped');
  assert.equal(a.revived.status, 'running');
  assert.equal(a.silent.status, 'quiet');
});

test('a resumed agent is running again even though meta says finished', () => {
  const a = byId().resumed;
  assert.equal(a.status, 'running');
  assert.equal(typeof a.quietMs, 'number');
});

test('finished agents have no quietMs or pendingTool; deleting meta.json keeps it finished', () => {
  const a = byId().ended;
  assert.deepEqual([a.status, a.quietMs, a.pendingTool, a.marks.length], ['finished', null, null, 1]);
  const metaFile = fileOf.ended.replace(/jsonl$/, 'meta.json');
  fs.rmSync(metaFile);
  const b = byId().ended;
  assert.equal(b.status, 'finished');
  assert.equal(b.description, '(no description)'); // meta mtime is part of the cache key
});

test('heavy fields come only from agentDetail, and only for scanned ids', () => {
  const a = byId().silent;
  for (const k of ['brief', 'report', 'actions']) assert.ok(!(k in a), k);
  const d = agentDetail('silent');
  assert.match(d.brief, /^Run: /);
  assert.equal(d.report, null);
  assert.equal(d.actions[0].target, 'npm test');
  assert.equal(d.status, 'quiet');
  assert.equal(agentDetail('nope'), null);
  assert.equal(agentDetail('../S1/subagents/agent-silent'), null);
});

test('main sessions use the same 10 minute threshold', () => {
  const f = path.join(proj, 'S9.jsonl');
  writeJsonl(f, [toolCall('s', 'Bash', { command: 'x' }, 5)]); age(f, 5);
  assert.equal(listSessions(proj, 30).find((s) => s.id === 'S9').status, 'running');
});
