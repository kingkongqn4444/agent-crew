// crew-learn: suggestions from made-up histories, each with its count; answered ones stay away; nothing is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir, ROOT } from './helpers/fixture.mjs';
import { suggestions } from '../scripts/crew-learn.mjs';

let unit = 0;
/** `n` closed units; `over` changes their fields. */
const units = (n, over = {}) => Array.from({ length: n }, () => ({
  v: 1, at: new Date(Date.UTC(2026, 0, 1, 0, ++unit)).toISOString(), plan: 'plans/r/plan.md', unit,
  kind: 'code', agent: 'crew-run', result: 'completed', failedChecks: 0, failedCommands: [], ...over,
}));
const retried = { failedChecks: 1 };

function project(records = [], { lessons, rules } = {}) {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, '.claude'));
  const write = (f, text) => fs.writeFileSync(path.join(dir, '.claude', f), text);
  if (records.length) write('crew-history.jsonl', records.map((r) => JSON.stringify(r)).join('\n') + '\n');
  if (lessons) write('crew-lessons.md', `# Crew lessons\n${lessons.map((l) => `- ${l}\n`).join('')}`);
  if (rules !== undefined) write('crew-context.md', `# Crew context\n\n- Test: \`npm test\`\n\n## Project rules\n\n${rules}\n`);
  return dir;
}
const text = (dir, kind) => suggestions(dir, kind).join('\n');

test('empty project and too little data: says how far, suggests nothing', () => {
  assert.deepEqual(suggestions(tempDir()), ['not enough data yet (0 of 5)']);
  assert.deepEqual(suggestions(project(units(4, retried))), ['not enough data yet (4 of 5)']);
});

test('weak agent: 40% retried or blocked suggests the next stronger one, with and without the crew: prefix', () => {
  const dir = project([...units(1, retried), ...units(1, { ...retried, result: 'blocked', agent: 'crew:crew-run' }), ...units(3, { agent: 'crew:crew-run' })]);
  assert.equal(text(dir), 'crew-run needed a retry or got blocked on 2 of 5 code tasks: give code tasks to crew-dev instead?');
  assert.match(text(project(units(5, { ...retried, agent: 'crew-dev' }))), /give code tasks to crew-arch instead\?/);
  assert.match(text(project(units(5, { ...retried, agent: 'crew-art', kind: 'image' }))), /split image tasks for crew-art into smaller ones\?/);
  assert.doesNotMatch(text(project([...units(1, retried), ...units(4)])), /instead/);
});

test('strong agent: crew-arch all first-time on code, never on design', () => {
  const arch = { agent: 'crew:crew-arch' };
  assert.equal(text(project(units(5, { ...arch, kind: 'docs' }))), 'crew-arch passed all 5 docs tasks on the first check: try one on crew-dev?');
  assert.doesNotMatch(text(project(units(8, { ...arch, kind: 'design' }))), /crew-dev/);
  assert.doesNotMatch(text(project([...units(5, arch), ...units(1, { ...arch, ...retried })])), /crew-dev/);
});

test('unproven is left out of the rates and said; the same plan and unit counts once', () => {
  const four = units(4, retried);
  const dir = project([...four, ...four, ...units(2, { result: 'unproven' })]);
  assert.equal(text(dir), 'not enough data yet (4 of 5)\n2 unproven results were left out of the counts.');
});

test('a command that failed in 3 units is named; one in 2 is not', () => {
  const failed = (cmd) => ({ ...retried, failedCommands: [cmd], agent: null });
  const dir = project([...units(3, failed('npm test')), ...units(2, failed('npm run lint'))]);
  assert.match(text(dir), /The command `npm test` failed in 3 of 5 tasks: add a project rule about it\?/);
  assert.doesNotMatch(text(dir), /lint/);
});

test('lessons: near-duplicates, and a kind with 20 first-time passes since', () => {
  const lessons = ['[code] always run the linter before closing a unit', '[code] always run the linter before closing the unit', '[docs] check links'];
  const dir = project(units(20, { agent: 'crew-dev' }), { lessons });
  assert.match(text(dir), /These two lessons say almost the same: "always run .*a unit" and "always run .*the unit": merge them\?/);
  assert.match(text(dir), /The last 20 code tasks all passed on the first check: remove or merge your 2 code lessons\?/);
  assert.doesNotMatch(text(dir), /docs/);
  assert.doesNotMatch(text(project(units(19), { lessons })), /last 20/);
  assert.doesNotMatch(text(project([...units(19), ...units(1, retried)], { lessons })), /last 20/);
});

test('answered suggestions do not come back; spaces and case in the lines do not matter', () => {
  const weak = units(5, retried);
  for (const line of ['- Routing: code -> crew-dev', '-  routing :  CODE->crew:crew-dev ', '* Routing: Code stays crew:crew-run', '- Routing: code -> crew-arch']) {
    assert.doesNotMatch(text(project(weak, { rules: line })), /instead/, line);
  }
  assert.match(text(project(weak, { rules: '- Routing: docs -> crew-dev' })), /instead/);
  // Accepted crew-dev for code, and crew-dev turns out too weak: that is a new question.
  assert.match(text(project(units(5, { ...retried, agent: 'crew-dev' }), { rules: '- Routing: code -> crew-dev' })), /crew-arch instead/);
  const cmd = units(3, { ...retried, failedCommands: ['npm test'], agent: null });
  assert.match(text(project(cmd, { rules: '' })), /`npm test`/); // the detected Test line is not an answer
  assert.doesNotMatch(text(project(cmd, { rules: '- No rule for `npm test`' })), /`npm test`/);
  const lessons = ['[code] one two three four five', '[code] one two three four five six'];
  const kept = project(units(20, { agent: 'crew-dev' }), { lessons, rules: '- keep lesson:  one two three four five\n- Keep lessons: Code\n- Use tabs.' });
  assert.doesNotMatch(text(kept), /lessons/);
});

test('command line: --kind narrows, at most 12 lines, nothing is written', () => {
  const many = Array.from({ length: 15 }, (_, i) => units(3, { ...retried, agent: `crew-${i}`, failedCommands: [`check-${i}`] })).flat();
  const dir = project([...many, ...units(5, { ...retried, kind: 'docs' })]);
  const before = fs.readdirSync(path.join(dir, '.claude'));
  const run = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts/crew-learn.mjs'), ...args],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  const all = run();
  assert.equal(all.status, 0, all.stderr);
  assert.equal(all.stdout.trimEnd().split('\n').length, 12);
  assert.match(all.stdout, /more not shown/);
  assert.equal(run('--kind', 'docs').stdout.trim(), 'crew-run needed a retry or got blocked on 5 of 5 docs tasks: give docs tasks to crew-dev instead?');
  assert.equal(run('--nope').status, 1);
  assert.deepEqual(fs.readdirSync(path.join(dir, '.claude')), before);
});

test('a block without a failed check is left out of the rates and said', () => {
  const dir = project([...units(3, retried), ...units(2), ...units(2, { result: 'blocked' })]);
  assert.match(text(dir), /3 of 5 code tasks/);
  assert.match(text(dir), /2 blocked results without a failed check were left out/);
});

test('escalation: the earlier agent is blamed, not the one that passed', () => {
  const earlier = [{ agent: 'crew:crew-run', failedChecks: 2, failedCommands: ['npm test'] }];
  const out = text(project(units(5, { agent: 'crew-dev', earlier })));
  assert.match(out, /^crew-run needed a retry or got blocked on 5 of 5 code tasks/);
  assert.doesNotMatch(out, /crew-dev needed/);
  assert.match(out, /`npm test` failed in 5 of 5 tasks/);
});

test('only the newest 20 results of an agent and kind are judged', () => {
  assert.doesNotMatch(text(project([...units(5, retried), ...units(16)])), /instead/);
  assert.doesNotMatch(text(project([...units(5, retried), ...units(16)])), /instead/);
  assert.match(text(project([...units(12), ...units(8, retried)])), /8 of 20 code tasks/);
  const cmd = units(3, { ...retried, failedCommands: ['npm test'] });
  assert.doesNotMatch(text(project([...cmd, ...units(20)])), /npm test/);
});

test('after an accepted routing line: quiet until the named agent has 5 new results and is itself too weak', () => {
  const rules = '- Routing: code -> crew-arch';
  const before = units(5, { ...retried, agent: 'crew-dev' });
  const arch = { agent: 'crew:crew-arch' };
  assert.doesNotMatch(text(project([...before, ...units(6, arch)], { rules })), /crew-dev|instead/);
  const down = '- Routing: code -> crew-arch\n- Routing: code -> crew-dev';
  const oldDev = units(5, { ...retried, agent: 'crew-dev' });
  const archRuns = units(5, arch);
  assert.doesNotMatch(text(project([...oldDev, ...archRuns, ...units(4, { ...retried, agent: 'crew-dev' })], { rules: down })), /instead/);
  assert.match(text(project([...oldDev, ...archRuns, ...units(5, { ...retried, agent: 'crew-dev' })], { rules: down })),
    /crew-dev needed .* 5 of 5 code tasks: give code tasks to crew-arch instead/);
});
