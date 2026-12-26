// The pure transcript parser: usage, end states, step marks, actions, brief/report/run link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTranscript } from '../monitor/transcript-parse.mjs';
import { split, textPart, toolPart, result, userText, handback, toolCall, toolResult, finalText } from './helpers/fixture.mjs';

const bash = (id, command) => toolPart(id, 'Bash', { command, description: 'Run it' });

test('usage counts once per message.id even when one message spans 3 rows', () => {
  const p = parseTranscript([
    ...split('m1', [textPart('a'), bash('b1', 'ls'), bash('b2', 'pwd')], 5, { ctx: 30_000, out: 50 }),
    ...split('m2', [textPart('b')], 4, { ctx: 40_000, out: 70 }),
  ]);
  assert.equal(p.outTokens, 120);
  assert.equal(p.readTokens, 70_000);
  assert.equal(p.context, 40_000);
  assert.equal(p.toolCalls, 2);
});

test('rows without message.id fall back to uuid, then to the row itself', () => {
  const row = { ...finalText('x', 3), uuid: 'u1' };
  assert.equal(parseTranscript([row, row]).outTokens, 100);
  assert.equal(parseTranscript([finalText('x', 3), finalText('x', 2)]).outTokens, 200);
});

test('finished: end_turn, handback, or meta.finished; a later user message reopens', () => {
  const done = [userText('do it', 9), finalText('Done.', 8)];
  assert.equal(parseTranscript(done).finished, true);
  assert.equal(parseTranscript([handback('h', 'report', 8), toolResult('h', 'ok', 8)]).finished, true);
  const resumed = [...done, userText('one more thing', 5)];
  assert.equal(parseTranscript(resumed, { finished: true }).finished, false);
  const working = [...resumed, toolCall('t', 'Read', { file_path: 'a' }, 4), toolResult('t', 'ok', 4)];
  assert.equal(parseTranscript(working, { finished: true }).finished, false);
  assert.equal(parseTranscript([...working, finalText('Again done.', 3)]).finished, true);
  const cut = [toolCall('c', 'Read', { file_path: 'a' }, 9), toolResult('c', 'ok', 9)];
  assert.equal(parseTranscript(cut, { finished: true }).finished, true);
  assert.equal(parseTranscript(cut).finished, false);
});

test('pendingTool is the tool_use without a result, gone once a new message arrives', () => {
  const rows = [...split('m', [bash('a', 'ls'), bash('b', 'npm test')], 5), result('a', 'ok', false, 5)];
  assert.deepEqual(parseTranscript(rows).pendingTool, { name: 'Bash', target: 'npm test', startAt: rows[1].timestamp });
  assert.equal(parseTranscript(rows, { finished: true }).finished, false);
  assert.equal(parseTranscript([...rows, userText('interrupted', 4)]).pendingTool, null);
  const again = [...rows, userText('go on', 4), toolCall('c', 'Bash', { command: 'make' }, 3)];
  assert.equal(parseTranscript(again).pendingTool.target, 'make');
});

test('STEP marks come from assistant text and handback only, at a line start', () => {
  const p = parseTranscript([
    userText('Reply with\nSTEP 1/3 done: from the brief', 9),
    ...split('m1', [textPart('STEP 1/3 done: parser written\nsome prose, STEP 3/3 done: mid-line'), bash('a', 'ls')], 8),
    result('a', 'STEP 3/3 done: from tool output', false, 8),
    ...split('m2', [textPart('STEP 2/3 failed: no agents here'), bash('b', 'ls')], 7),
    handback('h', 'STEP 3/3 done: all green\nSummary', 6),
  ]);
  assert.deepEqual(p.marks.map((m) => [m.n, m.total, m.ok, m.text]),
    [[1, 3, true, 'parser written'], [2, 3, false, 'no agents here'], [3, 3, true, 'all green']]);
  assert.ok(p.marks[0].at);
});

test('the same mark repeated in the final report counts once', () => {
  const p = parseTranscript([...split('m1', [textPart('STEP 1/1 done: ok'), bash('a', 'ls')], 8), finalText('STEP 1/1 done: ok', 7)]);
  assert.equal(p.marks.length, 1);
});

test('a mark closes the group: tools in the same message belong to the next step', () => {
  const p = parseTranscript([
    ...split('m1', [bash('a', 'ls')], 9),
    ...split('m2', [textPart('STEP 1/2 done: looked'), bash('b', 'pwd')], 8),
    handback('h', 'STEP 2/2 done: ok', 7),
  ]);
  assert.deepEqual(p.actions.map((a) => [a.target, a.step]), [['ls', 1], ['pwd', 2]]);
});

test('actions: kind and target', () => {
  const calls = [
    ['Read', { file_path: '/a.ts' }, 'read', '/a.ts'], ['Grep', { pattern: 'TODO' }, 'search', 'TODO'],
    ['Edit', { file_path: '/b.ts' }, 'edit', '/b.ts'], ['Agent', { description: 'build', prompt: 'long' }, 'agent', 'build'],
    ['WebFetch', { url: 'https://x.dev' }, 'web', 'https://x.dev'], ['mcp__x__do', { q: 'y' }, 'other', 'y'],
    ['Bash', { command: 'grep jest package.json' }, 'command', 'grep jest package.json'],
    ...['npm test', 'cd /a && pnpm run test', 'quiet-run.sh -n 15 -- node --test tests/x.mjs', 'npx vitest run', 'python -m pytest',
      'cargo test', 'CI=1 go test ./...', 'flutter test', 'yarn test:unit', 'jest --ci'].map((c) => ['Bash', { command: c }, 'test', c]),
  ];
  const p = parseTranscript(calls.map(([n, input], i) => toolCall(`t${i}`, n, input, 5)));
  assert.deepEqual(p.actions.map((a) => [a.kind, a.target]), calls.map((c) => [c[2], c[3]]));
});

test('actions: ok, exit code and times; unknown is never passed', () => {
  const run = (content, isError) => parseTranscript([toolCall('a', 'Bash', { command: 'npm test' }, 5), result('a', content, isError, 4)]).actions[0];
  const pick = (a) => [a.ok, a.exitCode];
  assert.deepEqual(pick(run('fine', false)), [true, null]);
  assert.deepEqual(pick(run('fine', undefined)), [true, null]);
  assert.deepEqual(pick(run('Exit code 2\nboom', true)), [false, 2]);
  assert.deepEqual(pick(run('denied', true)), [false, null]);
  assert.deepEqual(pick(run('x\n[exit 1] full log: /tmp/l.log (9 lines)', false)), [false, 1]);
  assert.deepEqual(pick(run('x\n[exit 0] full log: /tmp/l.log (9 lines)', true)), [true, 0]);
  const a = run('ok', false);
  assert.ok(Date.parse(a.endAt) > Date.parse(a.startAt));
  const open = parseTranscript([toolCall('a', 'Bash', { command: 'sleep 9' }, 5)]).actions[0];
  assert.deepEqual([open.endAt, open.ok, open.exitCode], [null, null, null]);
});

test('a test run whose exit code is hidden by a pipe or a later command has no known result', () => {
  const ok = (command) => parseTranscript([toolCall('a', 'Bash', { command }, 5), result('a', 'fine', false, 4)]).actions[0].ok;
  assert.equal(ok('npm test 2>&1 | tail -5'), null);
  assert.equal(ok('npm test; git status'), null);
  assert.equal(ok('cd a && npm test 2>&1'), true);
  assert.equal(ok('ls | head'), true);
});

test('brief, report and run link', () => {
  const brief = 'Run: /w/plans/x/plan.md U2\nBuild the thing';
  const p = parseTranscript([userText(brief, 9), handback('h', 'All good', 8), finalText('bye', 7)]);
  assert.equal(p.brief, brief);
  assert.equal(p.report, 'All good');
  assert.deepEqual(p.runRef, { planPath: '/w/plans/x/plan.md', unit: 'U2' });
  const none = parseTranscript([userText('just do it', 9), toolCall('a', 'Read', { file_path: 'x' }, 8)]);
  assert.equal(none.report, null);
  assert.equal(none.runRef, null);
  assert.equal(parseTranscript([userText('[U1] label only', 9), finalText('fin', 8)]).report, 'fin');
});
