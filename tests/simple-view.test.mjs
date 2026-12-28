// Simple view: plain groups and the headline sentence, run in a VM with a tiny fake page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { MONITOR } from './helpers/fixture.mjs';

const read = (f) => fs.readFileSync(path.join(MONITOR, f), 'utf8');
function load(search = '', saved = null, extra = {}) {
  const el = { addEventListener() {}, dataset: {}, querySelectorAll: () => [] };
  const ctx = vm.createContext({
    location: { search }, URLSearchParams, localStorage: { getItem: () => saved, setItem() {} }, $: () => el, view: {},
    document: { body: el, documentElement: {}, querySelectorAll: () => [], addEventListener() {} }, window: { addEventListener() {} },
    esc: (s) => String(s).replace(/</g, '&lt;'), fmt: String, live: (a) => a.status === 'running' || a.status === 'quiet',
    ROLES: { 'crew-dev': 'dev' }, role: (t) => (/crew-dev/.test(t) ? 'Coder' : t || 'Agent'), last: { now: '2026-12-01T00:00:00Z' }, ...extra,
  });
  vm.runInContext(['monitor-i18n.js', 'monitor-run-report.js', 'monitor-board-motion.js', 'monitor-simple-view.js'].map(read).join('\n'), ctx);
  return (expr) => vm.runInContext(expr, ctx);
}
// The stage normally comes from the server (unit-stage.mjs); these are the plain cases.
const COL = { verified: 'done', unproven: 'done', running: 'doing', quiet: 'doing', started: 'doing', waiting: 'ready', finished: 'test' };
const stage = (col, state = null, more = {}) => ({ col, state, why: '', waits: [], reviewId: null, ...more });
const unit = (state, steps = ['todo'], at = stage(COL[state] || 'need', state === 'finished' ? 'waiting' : null)) => ({ n: 1, name: state, state, stage: at, steps: steps.map((s) => ({ state: s, text: 'x <b>' })), depends: [], attempts: [] });
const say = (units, preflight = { state: 'ok', errors: [] }) => load()(`(() => { const r = ${JSON.stringify({ id: 'r', units, preflight })}; return headline(r, r.units.map(groupOf)); })()`)[0];

test('simple is the default; ?view= beats the saved choice; unknown values are ignored', () => {
  assert.equal(load()('pageView'), 'simple');
  assert.equal(load('', 'full')('pageView'), 'full');
  assert.equal(load('?view=simple', 'full')('pageView'), 'simple');
  assert.equal(load('?view=x')('pageView'), 'simple');
});

test('only a recorded gate counts as checked', () => {
  const group = (u) => load()(`groupOf(${JSON.stringify(u)})`);
  assert.deepEqual(['verified', 'unproven', 'finished', 'running', 'waiting', 'blocked'].map((s) => group(unit(s))), ['ok', 'said', 'test', 'doing', 'ready', 'need']);
});

test('headline: problems first, then work, and never "all done" without proof', () => {
  assert.equal(say([unit('running'), unit('blocked')]), 'need');
  assert.equal(say([unit('running'), unit('verified')]), 'doing');
  assert.equal(say([unit('verified'), unit('verified')]), 'ok');
  assert.equal(say([unit('verified'), unit('unproven')]), 'said');
  assert.equal(say([unit('waiting'), unit('verified')]), 'todo');
  assert.equal(say([unit('finished'), unit('verified')]), 'check');
  assert.equal(say([unit('finished'), unit('running')]), 'doing');
  assert.equal(say([unit('waiting')], { state: 'fail', errors: ['x'] }), 'need');
});

test('headline: a failed check nobody works on is not "testing"', () => {
  const tone = (groups, failed) => load()(`headline({ preflight: { state: 'ok', errors: [] } }, ${JSON.stringify(groups)}, ${failed})`)[0];
  assert.equal(tone(['test', 'ok'], 1), 'need');
  assert.equal(tone(['test', 'doing'], 1), 'doing');
});

test('plan text is escaped', () => {
  const html = load()(`simpleUnit({ id: 'r', units: [] }, ${JSON.stringify({ ...unit('blocked'), blocked: '<img>', name: '<i>' })}, null)`);
  assert.doesNotMatch(html, /<img>|<i>|x <b>/);
});

const run = load();
const card = (u, agent = null, all = false) => run(`simpleUnit({ id: 'r', project: 'shop', units: [] }, ${JSON.stringify(u)}, ${JSON.stringify(agent)}, ${all})`);

test('columns: all six always show, in the order of the work; "Needs you" is there only with cards, and first', () => {
  const cols = (units) => JSON.parse(run(`JSON.stringify(boardColumns([{ id: 'r', units: ${JSON.stringify(units)} }]).map((c) => [c.col, c.cards.map((x) => x.u.state)]))`));
  assert.deepEqual(cols([unit('waiting'), unit('running'), unit('finished'), unit('unproven'), unit('verified')]),
    [['backlog', []], ['ready', ['waiting']], ['doing', ['running']], ['test', ['finished']], ['review', []], ['done', ['unproven', 'verified']]]);
  assert.deepEqual(cols([unit('blocked')]).map((c) => c[0]), ['need', 'backlog', 'ready', 'doing', 'test', 'review', 'done']);
});

test('a card in backlog, testing and review says what it waits for or why it failed', () => {
  const at = (...a) => card(unit('finished', ['done'], stage(...a)));
  assert.match(card(unit('waiting', ['todo'], stage('backlog', null, { waits: [2, 4] }))), />waits for U2, U4</);
  assert.match(at('test', 'running'), /is-busy[^>]*data-col="test"[^]*>testing now</);
  assert.match(at('test', 'failed', { why: 'npm test: exit 1' }), /is-bad[^]*bc-why">npm test: exit 1<[^]*>tests failed</);
  assert.match(at('review', 'waiting'), />waiting for review</);
  assert.match(at('review', 'failed'), />review failed</);
  const open = load()(`unitOpen.set('r/1', true); simpleUnit({ id: 'r', units: [] }, ${JSON.stringify(unit('finished', ['done'], stage('review', 'passed', { reviewId: 'rev1' })))}, null)`);
  assert.match(open, /data-open="rev1"/);
});

test('the double tick of a checked step stays on one line', () => {
  assert.match(read('monitor-simple-view.css'), /\.bc-steps li span \{[^}]*white-space:nowrap/);
});

test('a card: id, role, step count, closed, and what happens now', () => {
  const u = { ...unit('running', ['done', 'done', 'doing', 'todo']), n: 2, agent: 'crew-dev', agentId: 'a1' };
  const html = card(u, { status: 'running', pendingTool: { name: 'Edit', target: 'a.js' } });
  assert.match(html, /data-card="r\/2"/);
  assert.match(html, />U2</);
  assert.match(html, /r-dev/);
  assert.match(html, />Coder</);
  assert.match(html, />2\/4</);
  assert.match(html, />Editing</);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /--p:50%/);
  assert.doesNotMatch(html, /bc-body/);
  assert.match(card(u, null, true), />shop U2</);
  assert.match(card(u, { status: 'quiet' }), />Quiet</);
  assert.match(card(u, { status: 'running' }), />Thinking</);
});

test('a card: closed without proof is "not checked", only a gate is "checked", a problem shows its reason while closed', () => {
  assert.match(card(unit('verified')), />checked</);
  assert.match(card(unit('unproven')), />not checked</);
  assert.match(card({ ...unit('blocked'), blocked: 'port taken' }), /bc-why">port taken</);
  assert.match(card(unit('stopped')), /bc-why">The agent stopped/);
  assert.match(card(unit('finished', ['failed'], stage('need'))), /bc-why">x &lt;b></);
});

test('an opened card shows the full line, its steps and the log button', () => {
  const open = load();
  const html = open(`unitOpen.set('r/1', true); simpleUnit({ id: 'r', units: [] }, ${JSON.stringify({ ...unit('running'), agentId: 'a1' })}, { status: 'running' })`);
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /class="bc-now">Thinking/);
  assert.match(html, /<ol class="bc-steps">/);
  assert.match(html, /data-open="a1"/);
});

const moves = (before, after) => JSON.parse(run(`JSON.stringify(cardMoves(new Map(${JSON.stringify(before)}), new Map(${JSON.stringify(after)})))`));
const at = (col, x, y) => ({ col, x, y });

test('motion: same column slides, a new column flies, unchanged and new cards stay put', () => {
  assert.deepEqual(moves([['a', at('todo', 0, 100)], ['b', at('doing', 200, 0)], ['c', at('todo', 0, 0)]],
    [['a', at('todo', 0, 40)], ['b', at('done', 400, 60)], ['c', at('todo', 0, 0)], ['new', at('todo', 0, 200)]]),
  [{ key: 'a', kind: 'slide', dx: 0, dy: 60, landed: false }, { key: 'b', kind: 'fly', dx: -200, dy: -60, landed: true }]);
});

test('motion: a flight is about 700 ms with a lift and a 2 degree tilt; a slide is 250 ms', () => {
  const frames = (kind) => JSON.parse(run(`JSON.stringify(motionFrames({ kind: '${kind}', dx: -200, dy: 30 }))`));
  assert.equal(frames('fly').options.duration, 700);
  assert.equal(frames('fly').frames[0].transform, 'translate(-200px, 30px)');
  assert.match(frames('fly').frames[1].transform, /scale\(1\.0\d\) rotate\(2deg\)/);
  assert.equal(frames('slide').options.duration, 250);
  assert.equal(frames('slide').frames.length, 2);
});

test('motion: nothing on first paint, after a context change, or with reduced motion', () => {
  let reduced = false;
  const animated = [];
  const run = load('', null, { matchMedia: () => ({ matches: reduced }) });
  let y = 0;
  const el = { dataset: { card: 'r/1', col: 'todo' }, classList: { add() {}, remove() {}, contains: () => false }, getBoundingClientRect: () => ({ left: 0, top: y }), animate: () => { animated.push(1); return {}; } };
  const root = { getBoundingClientRect: () => ({ left: 0, top: 0 }), querySelectorAll: () => [el] };
  const draw = (ctx) => { run('moveCards')(root, ctx, () => { y += 50; }); return animated.splice(0).length; };
  assert.equal(draw('en|run|a'), 0);
  assert.equal(draw('en|run|a'), 1);
  assert.equal(draw('vi|run|a'), 0);
  reduced = true;
  assert.equal(draw('vi|run|a'), 0);
});

test('the simple view uses only the shared colour variables', () => {
  assert.doesNotMatch(read('monitor-simple-view.css'), /#[0-9a-f]{3,8}\b|rgba?\(/i);
});

test('all plans: a long column shows its first 8 cards until asked for more; one plan is never cut', () => {
  const units = Array.from({ length: 11 }, (_, i) => ({ ...unit('verified'), n: i + 1 }));
  const html = (all, more = []) => load('', null, { view: { more: new Set(more) } })(`boardHtml({ agents: [] }, [{ id: 'r', project: 'shop', title: 'Plan A', units: ${JSON.stringify(units)} }], ${all})`);
  const count = (s) => s.match(/data-card=/g).length;
  assert.equal(count(html(true)), 8);
  assert.match(html(true), /data-more="bd:done"[^>]*>Show 3 more/);
  assert.match(html(true), /<\/span> <span>11<|Done <span>11</, 'the header still counts every card');
  assert.equal(count(html(true, ['bd:done'])), 11);
  assert.equal(count(html(false)), 11);
  assert.doesNotMatch(html(false), /data-more/);
});

test('a plan without steps shows no "0/0"; with all plans an id also names its plan', () => {
  assert.doesNotMatch(card(unit('unproven', [])), /0\/0/);
  const html = run(`simpleUnit({ id: 'r', project: 'shop', title: 'Plan A', units: [] }, ${JSON.stringify(unit('waiting'))}, null, true)`);
  assert.match(html, /class="bc-id" title="Plan A"/);
});

test('a redraw in the middle of a flight keeps the card flying to its column', () => {
  const moves = run(`cardMoves(new Map([['r/1', { col: 'done', x: 40, y: 0, flying: true }]]), new Map([['r/1', { col: 'done', x: 90, y: 0 }]]))`);
  assert.deepEqual(JSON.parse(JSON.stringify(moves)), [{ key: 'r/1', kind: 'fly', dx: -50, dy: 0, landed: true }]);
});
