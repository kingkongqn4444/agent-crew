// Dashboard language layer (monitor-i18n.js), run in a VM with a tiny fake browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { MONITOR } from './helpers/fixture.mjs';

const SRC = fs.readFileSync(path.join(MONITOR, 'monitor-i18n.js'), 'utf8');

/** Load the script in a fresh context; returns an evaluator for expressions in its global scope. */
function load({ search = '', saved = null, browser = 'en-US' } = {}) {
  const store = new Map(saved ? [['crew-lang', saved]] : []);
  const ctx = vm.createContext({
    location: { search }, navigator: { language: browser }, URLSearchParams,
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    document: { documentElement: {}, querySelectorAll: () => [], addEventListener() {} },
    window: { addEventListener() {} }, render() {}, orgKey: '', drawerHtml: '', reportHtmlKey: '',
  });
  vm.runInContext(SRC, ctx);
  const run = (expr) => vm.runInContext(expr, ctx);
  return { run, store };
}

test('English and Vietnamese define exactly the same keys', () => {
  const { run } = load();
  const en = run('Object.keys(I18N.en).sort()'), vi = run('Object.keys(I18N.vi).sort()');
  assert.deepEqual(vi, en);
  assert.ok(en.length > 100, `${en.length} keys`);
});

test('every entry renders to a non-empty string in both languages', () => {
  const { run } = load();
  const bad = run(`(() => { const out = []; const w = { n: 3, max: 60, len: 12, tool: 'Bash' };
    for (const l of ['en', 'vi']) for (const [k, v] of Object.entries(I18N[l])) {
      const s = typeof v === 'function' ? v(w.n, 7, 5, 9) : v;
      const s2 = k.startsWith('w.') ? v(w) : s;
      if (typeof s2 !== 'string' || !s2.trim() || /undefined|NaN|\\[object/.test(s2)) out.push(l + ':' + k + '=' + s2);
    } return out; })()`);
  assert.deepEqual([...bad], []); // copy: arrays from the VM have another realm's prototype
});

test('English is the default, even for a Vietnamese browser', () => {
  assert.equal(load({ browser: 'vi-VN' }).run('LANG'), 'en');
});

test('?lang= wins over the saved choice, which wins over the default', () => {
  assert.equal(load({ search: '?lang=vi', saved: 'en' }).run('LANG'), 'vi');
  assert.equal(load({ saved: 'vi' }).run('LANG'), 'vi');
  assert.equal(load({ search: '?lang=xx' }).run('LANG'), 'en');
});

test('setLang switches language, saves it and ignores unknown codes', () => {
  const { run, store } = load();
  run("setLang('vi')");
  assert.equal(run('LANG'), 'vi');
  assert.equal(store.get('crew-lang'), 'vi');
  run("setLang('fr')");
  assert.equal(run('LANG'), 'vi');
});

test('tr formats with arguments and English plurals', () => {
  const { run } = load();
  assert.equal(run("tr('steps', 1)"), '1 step');
  assert.equal(run("tr('steps', 34)"), '34 steps');
  assert.equal(run("tr('h.warn', 1)"), '1 agent stopped midway');
  assert.equal(run("tr('span', 5)"), '5 min');
  assert.equal(run("tr('span', 65)"), '1h05');
  run("setLang('vi')");
  assert.equal(run("tr('steps', 34)"), '34 bước');
  assert.equal(run("tr('span', 65)"), '1g05');
});

test('tr falls back to English, then to the key itself', () => {
  const { run } = load();
  run("setLang('vi'); delete I18N.vi.ctx");
  assert.equal(run("tr('ctx')"), 'context');
  assert.equal(run("tr('no.such.key')"), 'no.such.key');
});

test('waste warnings are worded from the numbers, with the server text as fallback', () => {
  const { run } = load();
  assert.equal(run("wt({ k: 'steps', n: 75, max: 60, t: 'x' })"), '75 steps > 60: split the work');
  run("setLang('vi')");
  assert.equal(run("wt({ k: 'ctx', n: 118, t: 'x' })"), 'ngữ cảnh 118K > 100K mà chưa bàn giao');
  assert.equal(run("wt({ k: 'ctx', t: 'old server text' })"), 'old server text');
});

test('no client script hard-codes Vietnamese text outside the dictionary', () => {
  const vi = /[ạảãầấậẩẫằắặẳẵẹẻẽềếệểễịỉĩọỏõồốộổỗờớợởỡụủũừứựửữỳỵỷỹđ]/i;
  for (const f of fs.readdirSync(MONITOR).filter((n) => /^monitor.*\.js$|\.html$/.test(n) && n !== 'monitor-i18n.js')) {
    const lines = fs.readFileSync(path.join(MONITOR, f), 'utf8').split('\n').filter((l) => vi.test(l));
    assert.deepEqual(lines, [], f);
  }
});

test('token counts are shown as whole numbers, K or M', () => {
  const src = fs.readFileSync(path.join(MONITOR, 'monitor.js'), 'utf8').match(/const fmt = .*;/)[0];
  const fmt = vm.runInNewContext(src + ' fmt');
  assert.deepEqual([fmt(720.0000000000273), fmt(0), fmt(undefined), fmt(41_500), fmt(2_160_000)], ['720', '0', '0', '42K', '2.2M']);
});

test('board and ops page texts exist, and the ones the ops page replaced are gone', () => {
  const { run } = load();
  assert.equal(run("tr('bd.need')"), 'Needs you');
  assert.equal(run("tr('bd.k.quiet')"), 'Quiet');
  assert.equal(run("tr('op.nowSub', 3, 1)"), '3 running · 1 quiet');
  assert.equal(run("tr('op.callsSub', 6)"), 'Past 6 hours');
  assert.equal(run("tr('op.rateSub', 12)"), 'Right now · peak 12');
  run("setLang('vi')");
  assert.equal(run("tr('op.nowSub', 3, 1)"), '3 đang chạy · 1 im lặng');
  assert.equal(run("tr('op.rateSub', 12)"), 'Lúc này · cao nhất 12');
  for (const k of ['nav.all', 'totalAgents', 'readTile', 'acctLimit', 'doneTitle', 'agentsTitle', 'al.for']) assert.equal(run(`I18N.en['${k}']`), undefined, k);
});
