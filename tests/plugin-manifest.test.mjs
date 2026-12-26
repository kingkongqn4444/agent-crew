// Plugin packaging: manifests, agents, skill, command and hook wiring are valid and consistent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers/fixture.mjs';

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const front = (p) => Object.fromEntries((read(p).match(/^---\n([\s\S]*?)\n---/) || [, ''])[1]
  .split('\n').map((l) => l.match(/^(\w[\w-]*):\s*(.*)$/)).filter(Boolean).map(([, k, v]) => [k, v.replace(/^"|"$/g, '')]));

test('plugin.json and marketplace.json parse and agree on the plugin name', () => {
  const plugin = JSON.parse(read('.claude-plugin/plugin.json')), market = JSON.parse(read('.claude-plugin/marketplace.json'));
  assert.equal(plugin.name, 'crew');
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
  assert.ok(market.plugins.some((p) => p.name === plugin.name && p.source === './'));
});

test('package.json version matches plugin.json', () => {
  assert.equal(JSON.parse(read('package.json')).version, JSON.parse(read('.claude-plugin/plugin.json')).version);
});

const AGENTS = { 'crew-arch': ['opus', 'high'], 'crew-dev': ['sonnet', 'medium'], 'crew-art': ['sonnet', 'medium'], 'crew-run': ['haiku', 'low'], 'crew-check': ['sonnet', 'low'] };

test('the 5 role agents exist with the documented model and effort', () => {
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'agents')).sort(), Object.keys(AGENTS).map((a) => `${a}.md`).sort());
  for (const [name, [model, effort]] of Object.entries(AGENTS)) {
    const f = front(`agents/${name}.md`);
    assert.equal(f.name, name);
    assert.equal(f.model, model, `${name} model`);
    assert.equal(f.effort, effort, `${name} effort`);
    assert.ok(f.description?.length > 20, `${name} description`);
  }
});

test('crew-check is read-only (no Write or Edit tools)', () => {
  assert.doesNotMatch(front('agents/crew-check.md').tools, /Write|Edit/);
});

test('every agent tells its model to use the token-saving scripts and hand off at ~100K', () => {
  for (const name of Object.keys(AGENTS)) {
    const body = read(`agents/${name}.md`);
    assert.match(body, /quiet-run\.sh/, name);
    if (name !== 'crew-check') assert.match(body, /100K/, name);
  }
});

test('the go skill and the watch command have frontmatter descriptions', () => {
  assert.equal(front('skills/go/SKILL.md').name, 'go');
  assert.ok(front('skills/go/SKILL.md').description.length > 50);
  assert.ok(front('commands/watch.md').description.length > 20);
  assert.match(read('commands/watch.md'), /\$\{CLAUDE_PLUGIN_ROOT\}\/monitor\/agent-monitor-server\.mjs/);
});

test('hooks.json is valid and every hook script it calls exists and is a bash script', () => {
  const hooks = JSON.parse(read('hooks/hooks.json')).hooks;
  const cmds = Object.values(hooks).flat().flatMap((h) => h.hooks.map((x) => x.command));
  assert.ok(cmds.length > 0);
  for (const c of cmds) {
    const rel = c.match(/\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\s]+)/)[1];
    assert.match(read(rel), /^#!\/bin\/bash/, rel);
  }
});

test('the scripts the agents reference exist and are executable', () => {
  for (const s of ['scripts/quiet-run.sh', 'scripts/peek-image.sh', 'hooks/session-start.sh']) {
    assert.ok(fs.statSync(path.join(ROOT, s)).mode & 0o111, `${s} is executable`);
  }
});

test('crew-dev works test first: red, then green, never weakening tests', () => {
  const body = read('agents/crew-dev.md');
  assert.match(body, /## Test first/);
  assert.match(body, /fail for the expected reason/);
  assert.match(body, /Never weaken, skip or delete a test/);
});

test('crew-arch finds the root cause before fixing and stops after 3 failed fixes', () => {
  const body = read('agents/crew-arch.md');
  assert.match(body, /## Debugging: root cause before any fix/);
  assert.match(body, /Reproduce it/);
  assert.match(body, /After 3 failed fixes, stop patching/);
});

test('crew-check reviews in two passes (spec, then quality) with a fixed verdict format', () => {
  const body = read('agents/crew-check.md');
  assert.match(body, /\*\*Spec pass\*\*[\s\S]*\*\*Quality pass\*\*/);
  assert.match(body, /`Spec: PASS\|FAIL`, `Quality: PASS\|FAIL`/);
});

test('the go skill isolates parallel code agents in git worktrees and asks for test-first evidence', () => {
  const skill = read('skills/go/SKILL.md');
  assert.match(skill, /own git worktree/);
  assert.match(skill, /git worktree add/);
  assert.match(skill, /git worktree remove/);
  assert.match(skill, /test-first evidence/);
});

test('every agent must bound its waits and stop its background shells before reporting', () => {
  for (const name of Object.keys(AGENTS)) assert.match(read(`agents/${name}.md`), /Never wait without a limit[\s\S]*stop your own background shells/, name);
});

test('all 5 agents carry the identical progress rule that the dashboard parses', () => {
  const rules = Object.keys(AGENTS).map((name) => read(`agents/${name}.md`).match(/^- Progress .*$/m)?.[0]);
  assert.ok(rules[0]);
  assert.equal(new Set(rules).size, 1);
  assert.match(rules[0], /`\[n\/total\]`[\s\S]*`STEP n\/total failed: /);
});

test('the go skill writes a run sheet, runs preflight before launch, records the gate, and stays short', () => {
  const skill = read('skills/go/SKILL.md');
  for (const s of ['crew-preflight.mjs', 'crew-close.mjs']) {
    assert.match(skill, new RegExp(s));
    assert.ok(fs.existsSync(path.join(ROOT, 'scripts', s)), s);
  }
  assert.match(skill, /Run: <absolute plan\.md path> U<n>/);
  assert.match(skill, /\| # \| Phase \| Status \| Agent \| Owns \| Depends \|/);
  assert.ok(skill.split('\n').length <= 77);
});

test('hooks.json wires the launch guard to Agent and the safety guard to the file and shell tools', () => {
  const pre = JSON.parse(read('hooks/hooks.json')).hooks.PreToolUse;
  const wired = pre.map((h) => `${h.matcher} ${h.hooks[0].command.split(' ').at(-1)}`);
  assert.deepEqual(wired, ['Agent launch', 'Bash|Read|Edit|Write|Grep safety']);
  for (const g of ['launch', 'safety']) assert.ok(fs.existsSync(path.join(ROOT, `hooks/guard-${g}.mjs`)), g);
});

test('every test file is listed in docs/test-cases.md', () => {
  const doc = read('docs/test-cases.md');
  for (const f of fs.readdirSync(path.join(ROOT, 'tests')).filter((n) => n.endsWith('.test.mjs'))) assert.ok(doc.includes(`tests/${f}`), f);
});

test('both READMEs open with the 4 first steps and state off switches, limits and credits', () => {
  for (const [file, first] of [['README.md', 'First time? 4 steps'], ['README.vi.md', 'Mới dùng? 4 bước']]) {
    const body = read(file);
    assert.equal(body.match(/^## (.*)$/m)[1], first, file);
    for (const s of ['CREW_LAUNCH_GUARD=off', 'CREW_SAFETY_GUARD=off', 'rsync --delete', 'docker exec', '"deny"', 'Jesse Vincent', 'Affaan Mustafa', 'YannJY02', 'Hugo Duprez']) assert.ok(body.includes(s), `${file}: ${s}`);
  }
});
