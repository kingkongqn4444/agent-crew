// Launch guard: a planned unit cannot start when the plan check is missing, failed or out of date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir, ROOT } from './helpers/fixture.mjs';
import { readRunSheet, sheetKey } from '../monitor/run-sheet.mjs';

const WRAPPER = path.join(ROOT, 'hooks', 'crew-guard.sh');
const NODE_PATH = `${path.dirname(process.execPath)}:/usr/bin:/bin`;

/** Run the wrapper like Claude Code does: the hook input on stdin. */
const guard = (input, { env = {}, name = 'launch', script = WRAPPER } = {}) => spawnSync('/bin/bash', [script, name], {
  input: typeof input === 'string' ? input : JSON.stringify(input),
  encoding: 'utf8', env: { PATH: NODE_PATH, ...env },
});
const launch = (prompt) => ({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { prompt, subagent_type: 'crew:crew-dev' } });

/** A one-unit run sheet. `check` is true (passed), false (failed) or absent (never checked). */
function plan(check) {
  const dir = path.join(tempDir(), 'plans', "r 1's");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'plan.md');
  fs.writeFileSync(file, '| # | Phase | Status |\n|---|---|---|\n| 1 | Setup | pending |\n');
  if (check !== undefined) {
    fs.writeFileSync(path.join(dir, 'preflight.json'), JSON.stringify({ ok: check, sheetKey: sheetKey(readRunSheet(file)) }));
  }
  return file;
}

const silent = (r) => assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
/** The deny answer's reason. */
function denied(r) {
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PreToolUse');
  assert.equal(out.permissionDecision, 'deny');
  return out.permissionDecisionReason;
}
/** The command at the end of a reason, run by a real shell, must reach that very plan. */
function assertCommandFor(reason, file) {
  assert.match(reason, /crew-preflight\.mjs/);
  const command = reason.slice(reason.indexOf('node '));
  const words = spawnSync('/bin/bash', ['-c', `printf '%s\\n' ${command}`], { encoding: 'utf8' }).stdout.trim().split('\n');
  assert.deepEqual(words, ['node', path.join(ROOT, 'scripts', 'crew-preflight.mjs'), file]);
}

test('a passed check lets the launch through', () => {
  silent(guard(launch(`Run: ${plan(true)} U1\nDo it.`)));
});

test('a missing, failed or out-of-date check denies with the command to run', () => {
  const stale = plan(true);
  fs.appendFileSync(stale, '| 2 | Added later | pending |\n');
  for (const [file, why] of [[plan(), /no plan check/], [plan(false), /failed/], [stale, /changed/]]) {
    const reason = denied(guard(launch(`Run: ${file} U1\nDo it.`)));
    assert.match(reason, why);
    assertCommandFor(reason, file);
  }
});

test('an unknown unit or plan is denied', () => {
  const file = plan(true);
  assert.match(denied(guard(launch(`Run: ${file} U9`))), /no unit U9/);
  const gone = path.join(tempDir(), 'plan.md');
  const reason = denied(guard(launch(`Run: ${gone} U1`)));
  assert.match(reason, /no run sheet/);
  assertCommandFor(reason, gone);
});

test('prompts that are not a planned unit are ignored', () => {
  const file = plan();
  for (const prompt of ['Fix the bug.', `Read this.\nRun: ${file} U1`, 'Run: the tests']) silent(guard(launch(prompt)));
  silent(guard({ tool_name: 'Agent', tool_input: {} }));
});

test('a Run: line naming a plan.md that does not parse is denied with the format', () => {
  const file = plan(true);
  for (const line of ['Run: plans/r/plan.md U1', `Run: "${file}" U1`, `Run: ${file} Unit 1`, `Run: \`${file}\` U1`]) {
    assert.match(denied(guard(launch(`${line}\nDo it.`))), /Run: \/absolute\/path\/to\/plan\.md U<n>/, line);
  }
});

test('a symlinked plan.md is judged where it really is', () => {
  const file = plan(true);
  fs.writeFileSync(path.join(path.dirname(file), 'phase-01-a.md'), '- [ ] a\n');
  fs.writeFileSync(path.join(path.dirname(file), 'preflight.json'), JSON.stringify({ ok: true, sheetKey: sheetKey(readRunSheet(file)) }));
  const link = path.join(tempDir(), 'plan.md');
  fs.symlinkSync(file, link);
  silent(guard(launch(`Run: ${link} U1`)));
});

test('broken input and internal errors let the launch through', () => {
  silent(guard('not json Run: /x/plan.md U1'));
  silent(guard(''));
  const dir = path.join(tempDir(), 'plan.md'); // a folder, not a file: reading it throws
  fs.mkdirSync(dir);
  silent(guard(launch(`Run: ${dir} U1`)));
});

test('the wrapper stays silent when switched off, without Node, or without its guard file', () => {
  const input = launch(`Run: ${plan()} U1`);
  silent(guard(input, { env: { CREW_LAUNCH_GUARD: 'off' } }));
  silent(guard(input, { env: { PATH: '/bin' } }));
  const lone = path.join(tempDir(), 'crew-guard.sh');
  fs.copyFileSync(WRAPPER, lone);
  silent(guard(input, { script: lone }));
});

test('the wrapper passes only its own calls on, with the input intact and the exit code kept', () => {
  const dir = tempDir();
  const script = path.join(dir, 'crew-guard.sh');
  fs.copyFileSync(WRAPPER, script);
  for (const name of ['launch', 'safety']) {
    fs.writeFileSync(path.join(dir, `guard-${name}.mjs`), 'process.stdin.pipe(process.stdout); process.exitCode = 2;');
  }
  for (const [name, mine, other] of [['launch', 'Run: x \\n "%s"', 'crew:crew-dev'], ['safety', 'crew:crew-dev', 'Run: x']]) {
    const r = guard(mine, { name, script });
    assert.deepEqual([r.status, r.stdout], [2, mine]);
    silent(guard(other, { name, script }));
  }
  silent(guard('crew:crew-dev', { name: 'safety', script, env: { CREW_SAFETY_GUARD: 'off' } }));
});

test('hooks.json wires both guards and keeps the SessionStart reminder', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
  assert.match(hooks.SessionStart[0].hooks[0].command, /session-start\.sh/);
  assert.deepEqual(hooks.PreToolUse.map((h) => [h.matcher, h.hooks[0].command.split(' ').at(-1), h.hooks[0].timeout]),
    [['Agent', 'launch', 10], ['Bash|Read|Edit|Write|Grep', 'safety', 10]]);
});
