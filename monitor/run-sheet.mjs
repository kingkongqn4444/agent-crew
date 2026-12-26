// Parser for run sheets: the phase table in plans/<run>/plan.md plus one phase file per unit (the unit's brief).
// Read-only. Old plans without Agent/Owns/Depends columns load too. CRLF is tolerated.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const STATUSES = ['pending', 'in-progress', 'completed', 'blocked'];

/** Indexes of the lines outside ``` fences. */
export function proseLines(lines) {
  let fenced = false;
  return lines.map((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) { fenced = !fenced; return -1; }
    return fenced ? -1 : i;
  }).filter((i) => i >= 0);
}

/** A table line split on unescaped pipes; `join('|')` gives the line back. */
export const splitCells = (line) => line.split(/(?<!\\)\|/);

/** The contiguous `- Key: value` lines around the first unfenced `- Status:` line, or null. */
export function metaBlock(lines) {
  const prose = new Set(proseLines(lines));
  const status = [...prose].find((i) => /^- Status:/.test(lines[i]));
  if (status === undefined) return null;
  const meta = (i) => prose.has(i) && /^- [A-Z][\w -]*:(\s|$)/.test(lines[i]);
  let from = status, to = status;
  while (meta(from - 1)) from--;
  while (meta(to + 1)) to++;
  return { status, from, to };
}

/** The phase table (header has `#` first and a `Status` column): column positions in `splitCells(line)` and its rows. */
export function parseTable(lines) {
  let cols = null;
  const rows = [];
  for (const i of proseLines(lines)) {
    const cells = splitCells(lines[i]);
    if (cells.length < 3 || cells[0].trim()) { if (cols) break; continue; }
    const values = cells.map((c) => c.trim().replace(/\\\|/g, '|'));
    if (!cols) {
      if (values[1] === '#' && values.some((v) => v.toLowerCase() === 'status')) cols = Object.fromEntries(values.map((v, at) => [v.toLowerCase(), at]));
    } else if (/^\d+$/.test(values[1])) rows.push({ line: i, n: Number(values[1]), values });
  }
  return { cols, rows };
}

/** Line numbers of the step checkboxes: those under "## Todo List" or "## Steps" if present, else all. */
export function stepLines(lines) {
  let section = '';
  const all = [], listed = [];
  for (const i of proseLines(lines)) {
    const heading = lines[i].match(/^#{2,}\s+(.*?)\s*$/);
    if (heading) section = heading[1].toLowerCase();
    if (!/^\s*[-*] \[[ xX]\] /.test(lines[i])) continue;
    all.push(i);
    if (section === 'todo list' || section === 'steps') listed.push(i);
  }
  return listed.length ? listed : all;
}

/** Path of unit `n`'s phase file, or null. Never resolves to a file outside the run folder. */
export function unitFile(dir, n, link = '') {
  const linked = link.match(/\]\(([^)#]+\.md)\)/)?.[1];
  const name = linked || fs.readdirSync(dir).sort().find((f) => new RegExp(`^phase-0*${n}-.*\\.md$`).test(f));
  if (!name) return null;
  const file = path.resolve(dir, name);
  if (!fs.existsSync(file)) return null;
  return fs.realpathSync(file).startsWith(fs.realpathSync(dir) + path.sep) ? file : null;
}

// A backticked entry is one entry whatever it holds (spaces, commas), and so is a `{a,b}` group.
const list = (cell = '') => (cell.match(/(?:`[^`]*`|\{[^{}]*\}|[^,\s`{}]|[`{}])+/g) || [])
  .map((v) => v.replace(/`/g, '').trim()).filter((v) => v && v !== '-');

/** `- Check:` commands, plus the lines that look like a Check bullet but cannot be read as one. */
function checkLines(lines) {
  const checks = [], badChecks = [];
  for (const i of proseLines(lines)) {
    if (!/^\s*[-*+]\s+\**\s*checks?\s*\**\s*:/i.test(lines[i])) continue;
    const cmd = lines[i].match(/^- Check:[ \t]*`([^`]*[^`\\\s])`[ \t]*$/)?.[1];
    if (cmd?.trim()) checks.push(cmd);
    else badChecks.push({ line: i + 1, text: lines[i].trim() });
  }
  return { checks, badChecks };
}

export const KINDS = ['code', 'test', 'docs', 'design', 'image', 'game', 'marketing', 'ops'];
/** Kind of work: the brief's Kind line, else the playbook it names, else "other". What crew learns is grouped by it. */
function kindOf(named, lines) {
  const kind = named?.trim().toLowerCase() || lines.join('\n').match(/playbooks\/(\w+)\.md/)?.[1];
  return KINDS.includes(kind) ? kind : 'other';
}
/** A Kind line that names no kind (it counts as "other"), else null. */
const wrongKind = (named) => (named && ![...KINDS, 'other'].includes(named.toLowerCase()) ? named : null);

function readUnit(dir, cols, { n, values }) {
  const cell = (name) => values[cols[name]] ?? '';
  const file = unitFile(dir, n, cell('link'));
  const lines = file ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  const prose = proseLines(lines).map((i) => lines[i]);
  const fieldIn = (from, key) => from.map((l) => l.match(new RegExp(`^- ${key}:[ \\t]*(.*?)\\s*$`))).find(Boolean)?.[1] || null;
  const field = (key) => fieldIn(prose, key);
  const block = metaBlock(lines);
  const meta = (key) => fieldIn(block ? lines.slice(block.from, block.to + 1) : [], key); // evidence counts only there
  const depends = list(cell('depends')).map((d) => (/^U?\d+$/i.test(d) ? Number(d.replace(/^u/i, '')) : d));
  const calls = field('Calls')?.match(/\d+/)?.[0];
  return {
    n, name: cell('phase') || values[2], status: cell('status'), file,
    agent: cell('agent').replace(/^-$/, '') || field('Owner') || '',
    owns: list(cell('owns')), depends, calls: calls ? Number(calls) : null, ...checkLines(lines), gate: meta('Gate'), blocked: meta('Blocked'),
    kind: kindOf(field('Kind'), lines), badKind: wrongKind(field('Kind')),
    steps: stepLines(lines).map((i) => ({ text: lines[i].replace(/^\s*[-*] \[.\] /, '').trim(), done: /\[[xX]\]/.test(lines[i]) })),
  };
}

/** Hash of what preflight judged. Progress (status, ticks, gate) is left out, so only a changed plan makes a check out of date. */
export function sheetKey(sheet) {
  const plan = sheet.units.map((u) => [u.n, u.name, u.agent, u.owns, u.depends, u.calls, u.steps.map((s) => s.text), ...(u.checks.length ? [u.checks] : []),
    ...(u.badChecks.length ? [{ bad: u.badChecks.map((b) => b.text) }] : [])]);
  return crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0, 16);
}

/** A run sheet and its units. Throws only if plan.md itself cannot be read. */
export function readRunSheet(planFile) {
  const file = path.resolve(planFile);
  const dir = path.dirname(file);
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const { cols, rows } = parseTable(lines);
  return { planFile: file, dir, mtimeMs: fs.statSync(file).mtimeMs, units: rows.map((r) => readUnit(dir, cols, r)) };
}
