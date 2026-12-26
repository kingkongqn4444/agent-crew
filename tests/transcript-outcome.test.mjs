// Results must be proven: exit lines, test detection, odd input shapes, resumes and abandoned calls.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { kindOf, outcomeOf } from '../monitor/transcript-actions.mjs';
import { parseTranscript } from '../monitor/transcript-parse.mjs';
import { marksIn } from '../monitor/transcript-progress.mjs';
import { tempDir, dashed, writeAgent, MONITOR, textPart, toolPart, userText, handback, toolCall, toolResult, result, finalText } from './helpers/fixture.mjs';

const run = (command, content = '', over = {}) => outcomeOf({ content, ...over }, 'Bash', { command }).ok;
const exit = (n) => `[exit ${n}] full log: /tmp/a.log (3 lines)`;

test('several exit lines: any non-zero fails with the first such code', () => {
  const two = 'quiet-run.sh -- npm test; quiet-run.sh -- npm run build';
  assert.deepEqual(outcomeOf({ content: `x\n${exit(2)}\ny\n${exit(1)}\n${exit(0)}` }, 'Bash', { command: two }), { ok: false, exitCode: 2 });
  assert.deepEqual(outcomeOf({ content: `${exit(0)}\n${exit(0)}` }, 'Bash', { command: two }), { ok: true, exitCode: 0 });
});

test('a test runner named inside quotes is not a test run', () => {
  for (const c of ['grep -E "jest|vitest" package.json', 'git commit -m "fix (npm test)"', "echo 'npm test'", 'echo "npm test"', 'git commit -m "a \\" ; npm test"', 'bash -c "npm test"']) {
    assert.equal(kindOf('Bash', { command: c }), 'command', c);
  }
  assert.equal(kindOf('Bash', { command: 'quiet-run.sh -g "error|FAIL" -- npm test' }), 'test');
});

test('a background test run has no result yet', () => {
  assert.equal(run('npm test & sleep 1'), null);
  assert.equal(run('npm test > log &'), null);
  assert.equal(run('npm test', 'Command running in background with ID: b1. Output is being written to: /x'), null);
  for (const c of ['npm test 2>&1', 'npm test &> log', 'cd a && npm test', 'npm test && echo ok', 'npm test -- -t "a|b;c"']) assert.equal(run(c), true, c);
});

test('a wrapped run keeps its exit line; an unwrapped test next to one stays unknown', () => {
  assert.equal(run('quiet-run.sh -n 15 -g "error|FAIL" -- npm test; echo x', exit(0)), true);
  assert.equal(run('quiet-run.sh -- npx vitest run | cat', exit(0)), true);
  assert.equal(run('quiet-run.sh -- npm run build; npm test | tail', exit(0)), null);
  assert.equal(run('quiet-run.sh -- npm run build && npm test', `${exit(0)}\nboom`, { is_error: true }), null);
});

test('only the head of a long command is tested, but a pipe after it still hides the exit', () => {
  assert.equal(kindOf('Bash', { command: `${'true; '.repeat(2000)}npm test` }), 'command');
  assert.equal(run(`npm test ${'a '.repeat(4000)}| tail`), null);
});

const parse = (rows) => parseTranscript(rows);

test('odd shapes do not throw', () => {
  for (const input of [null, ['ls'], { command: null }, { command: ['ls'], description: 7 }, 'x']) {
    for (const name of ['Bash', 'mcp__x__run']) {
      parse([userText('b', 9), toolCall('1', name, input, 8), toolResult('1', 'ok', 7)]);
    }
  }
  const nullPart = finalText('x', 3);
  nullPart.message.content.push(null);
  parse([null, userText('b', 9), nullPart, { type: 'user', message: { content: [null] } },
    toolCall('1', 'Read', {}, 2), toolResult('1', [null, { type: 'text', text: 'ok' }], 1)]);
});

test('a file that cannot be parsed is read once until it changes', async () => {
  const home = tempDir(); process.env.HOME = home;
  const { listAgents } = await import('../monitor/agent-monitor-data.mjs');
  const proj = path.join(home, '.claude', 'projects', dashed('/w'));
  const file = writeAgent(proj, 's', 'bad', {}, [{}], 1);
  const spy = mock.method(fs, 'readFileSync');
  listAgents(proj); listAgents(proj);
  const reads = spy.mock.calls.filter((c) => c.arguments[0] === file).length;
  spy.mock.restore();
  assert.equal(reads, 1);
});

test('a resume clears the old handback: report is the newest final text', () => {
  const rows = [userText('b', 9), handback('h', 'FIRST', 8), toolResult('h', 'ok', 8), userText('more work', 7)];
  assert.equal(parse(rows).report, null);
  assert.equal(parse([...rows, finalText('SECOND', 6)]).report, 'SECOND');
});

test('a call abandoned before a resume is marked and never shown as running', () => {
  const p = parse([userText('b', 9), toolCall('1', 'Bash', { command: 'npm test' }, 8), userText('continue', 7), toolCall('2', 'Bash', { command: 'ls' }, 6)]);
  assert.deepEqual(p.actions.map((a) => Boolean(a.abandoned)), [true, false]);
  const ctx = vm.createContext({ tr: (k) => k, document: { addEventListener() {} }, input: p.actions });
  vm.runInContext(fs.readFileSync(path.join(MONITOR, 'monitor-agent-log.js'), 'utf8'), ctx);
  assert.equal(vm.runInContext('JSON.stringify(groupActions(input, true)[0].lines.map((l) => l.running))', ctx), '[false,true]');
});

test('a first STEP line covering several steps does not put earlier work in step 1', () => {
  const work = [userText('b', 9), toolCall('1', 'Bash', { command: 'ls' }, 8), toolResult('1', '', 7)];
  assert.deepEqual(parse([...work, finalText('STEP 1-3/3 done: all', 6)]).actions.map((a) => a.step), [null]);
  assert.deepEqual(parse([...work, finalText('STEP 1/3 done: one', 6)]).actions.map((a) => a.step), [1]);
});

test('a non-test command that fails after a wrapped success is a failure', () => {
  const rows = [toolCall('z', 'Bash', { command: 'quiet-run.sh -- make && ./deploy' }, 5), result('z', 'Exit code 3\n[exit 0] full log: /tmp/l.log (9 lines)', true, 4)];
  const { ok, exitCode } = parseTranscript(rows).actions[0];
  assert.deepEqual([ok, exitCode], [false, 3]);
});

test('STEP lines are found quickly in long whitespace', () => {
  const started = Date.now();
  assert.deepEqual(marksIn('\n'.repeat(200_000) + ' '.repeat(200_000) + '\nSTEP 1/2 done: ok').map((m) => m.n), [1]);
  assert.ok(Date.now() - started < 1000);
});
