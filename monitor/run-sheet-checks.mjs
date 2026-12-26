// Pre-launch checks of a run sheet (pure functions over readRunSheet() output).
import path from 'node:path';
import { KINDS, STATUSES } from './run-sheet.mjs';

const MAX_CALLS = 60, MAX_WAVE = 4, MIN_STEPS = 2, MAX_STEPS = 8;
export const bareAgent = (name) => String(name).replace(/^crew:/, '');

/** An Owns entry as its literal leading path; `glob` is false for a plain file or a whole tree (`dir/**`). */
function parseOwn(raw) {
  const clean = raw.replace(/^(\.\/)+/, '').replace(/(^|\/)\*\*(\/\*)?$/, '').replace(/\/+$/, '').replace(/^\.$/, '');
  const parts = clean.split('/');
  const at = parts.findIndex((p) => /[*?{]/.test(p)); // "[" is literal: app/[id]
  return { raw, clean, glob: at >= 0, prefix: at >= 0 ? parts.slice(0, at).join('/') : clean };
}

const within = (parent, child) => parent === '' || child === parent || child.startsWith(parent + '/');

function globRegex(glob) {
  const body = glob.replace(/\*\*\/|\*\*|\*|\?|\{[^}]*\}|[.+^$()|\\{}[\]]/g, (t) => {
    if (t === '**/') return '(?:.*/)?';
    if (t === '**') return '.*';
    if (t === '*') return '[^/]*';
    if (t === '?') return '[^/]';
    return t.length > 1 ? `(?:${t.slice(1, -1).replace(/[.+^$()|\\[\]]/g, '\\$&').replace(/,/g, '|')})` : `\\${t}`;
  });
  return new RegExp(`^${body}(?:/.*)?$`);
}

/** Whether an Owns entry covers `file`, and the literal folder a walk for it would start in. */
export function covers(entry, file) {
  const own = parseOwn(entry);
  return own.glob ? globRegex(own.clean).test(file) : within(own.clean, file);
}
export const ownBase = (entry) => parseOwn(entry).prefix;

/** 'error' = same path or a parent of it, 'warning' = shared prefix that may not collide, null = apart. */
function collision(a, b) {
  if (a.glob && b.glob) {
    if (a.clean === b.clean) return 'error';
    return within(a.prefix, b.prefix) || within(b.prefix, a.prefix) ? 'warning' : null;
  }
  if (!a.glob && !b.glob) return within(a.clean, b.clean) || within(b.clean, a.clean) ? 'error' : null;
  const [lit, glob] = a.glob ? [b, a] : [a, b];
  if (globRegex(glob.clean).test(lit.clean) || within(lit.clean, glob.prefix)) return 'error';
  return within(glob.prefix, lit.clean) ? 'warning' : null;
}

/** Every unit `n` depends on, directly or through others. */
function ancestors(byN, n, seen = new Set()) {
  for (const d of byN.get(n)?.depends || []) {
    if (byN.has(d) && !seen.has(d)) { seen.add(d); ancestors(byN, d, seen); }
  }
  return seen;
}

/** { errors, warnings, waves: { n: depth } }. `knownAgents` holds names without the crew: prefix. */
export function checkRunSheet(sheet, { knownAgents }) {
  const errors = [], warnings = [], waves = {};
  const add = (into, code, units, message) => into.push({ code, units, message });
  const byN = new Map(sheet.units.map((u) => [u.n, u]));
  const deps = new Map(sheet.units.map((u) => [u.n, ancestors(byN, u.n)]));
  if (!sheet.units.length) add(errors, 'no-units', [], 'no phase table rows found (header must start with "#")');

  const cyclic = sheet.units.filter((u) => deps.get(u.n).has(u.n)).map((u) => u.n);
  if (cyclic.length) add(errors, 'cycle', cyclic, `dependency cycle: ${cyclic.map((n) => `U${n}`).join(', ')}`);
  const depth = (n) => waves[n] ??= 1 + Math.max(0, ...byN.get(n).depends.filter((d) => byN.has(d)).map(depth));
  for (const u of sheet.units) if (![u.n, ...deps.get(u.n)].some((n) => cyclic.includes(n))) depth(u.n);

  const seen = new Set();
  for (const u of sheet.units) {
    const id = `U${u.n}`, one = [u.n];
    if (seen.has(u.n)) add(errors, 'duplicate-unit', one, `${id}: number used twice`);
    seen.add(u.n);
    if (!u.file) add(errors, 'missing-file', one, `${id}: no phase file in the run folder`);
    else if (!u.steps.length) add(errors, 'no-steps', one, `${id}: no "- [ ]" steps`);
    else if (u.steps.length < MIN_STEPS || u.steps.length > MAX_STEPS) add(warnings, 'step-count', one, `${id}: ${u.steps.length} steps (aim for ${MIN_STEPS}-${MAX_STEPS})`);
    if (!STATUSES.includes(u.status)) add(errors, 'bad-status', one, `${id}: bad status "${u.status}"`);
    for (const d of u.depends) if (!byN.has(d)) add(errors, 'unknown-dependency', one, `${id}: unknown dependency "${d}"`);
    if (u.calls > MAX_CALLS) add(errors, 'calls-high', one, `${id}: Calls ${u.calls} > ${MAX_CALLS}, split the unit`);
    else if (u.file && u.calls == null) add(warnings, 'calls-missing', one, `${id}: no "- Calls:" line`);
    for (const bad of u.badChecks || []) {
      add(errors, 'bad-check', one, `${id}: ${path.basename(u.file)} line ${bad.line} is not "- Check: \`one command\`": ${bad.text}`);
    }
    if (u.badKind) add(warnings, 'bad-kind', one, `${id}: unknown Kind "${u.badKind}" (counts as other); use one of: ${KINDS.join(', ')}`);
    const agent = bareAgent(u.agent);
    if (!u.owns.length && agent !== 'crew-check') add(errors, 'no-owns', one, `${id}: no Owns paths`);
    if (!knownAgents.has(agent)) add(warnings, 'unknown-agent', one, `${id}: agent "${u.agent || 'none'}" not found (built-in types are not listed)`);
  }

  for (const [i, a] of sheet.units.entries()) {
    for (const b of sheet.units.slice(i + 1)) {
      if (deps.get(a.n).has(b.n) || deps.get(b.n).has(a.n)) continue;
      const hits = a.owns.flatMap((x) => b.owns.map((y) => ({ x, y, level: collision(parseOwn(x), parseOwn(y)) })));
      const hit = hits.find((h) => h.level === 'error') || hits.find((h) => h.level);
      if (!hit) continue;
      const where = hit.x === hit.y ? hit.x : `${hit.x} and ${hit.y}`;
      if (hit.level === 'error') add(errors, 'overlap', [a.n, b.n], `U${a.n} and U${b.n} can run together and both own ${where}`);
      else add(warnings, 'maybe-overlap', [a.n, b.n], `U${a.n} and U${b.n} may collide: ${where}`);
    }
  }

  for (const wave of new Set(Object.values(waves))) {
    const units = Object.keys(waves).filter((n) => waves[n] === wave).map(Number);
    if (units.length > MAX_WAVE) add(errors, 'wave-too-large', units, `wave ${wave} has ${units.length} units (max ${MAX_WAVE})`);
  }
  return { errors, warnings, waves };
}
