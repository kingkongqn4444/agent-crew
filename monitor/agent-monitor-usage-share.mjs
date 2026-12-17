// Estimates how much of the account's 5-hour and weekly limit each session used.
// Anthropic reports only account-wide utilization (read from the usage cache a hook writes; never fetched here),
// so a session's share = its token cost / all Claude Code token cost in the same window x account utilization.
// Cost counts the session's own transcript plus its subagents, across every project on this machine.
// Transcripts are read incrementally (from the last byte offset), in the background. Read-only.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PROJECTS = path.join(os.homedir(), '.claude', 'projects');
const USAGE_CACHE = path.join(os.tmpdir(), 'ck-usage-limits-cache.json');
const WEEK_MS = 7 * 86400e3, FIVE_H_MS = 5 * 3600e3, CHUNK = 8 << 20;
// Relative $/MTok weights: [input, output, cache read, cache write]. Only ratios matter.
const PRICE = { opus: [5, 25, 0.5, 6.25], sonnet: [3, 15, 0.3, 3.75], haiku: [1, 5, 0.1, 1.25] };
const files = new Map(); // file -> { offset, carry, session, seen:Set, entries:[{t, cost}] }
let scanning = false, ready = false;

function cost(model = '', u = {}) {
  const p = PRICE[/haiku/.test(model) ? 'haiku' : /sonnet/.test(model) ? 'sonnet' : 'opus'];
  return ((u.input_tokens || 0) * p[0] + (u.output_tokens || 0) * p[1]
    + (u.cache_read_input_tokens || 0) * p[2] + (u.cache_creation_input_tokens || 0) * p[3]) / 1e6;
}

/** Every transcript touched this week: <project>/<session>.jsonl and <project>/<session>/subagents/*.jsonl. */
function transcripts(since) {
  const out = [];
  const add = (file, session) => { try { if (fs.statSync(file).mtimeMs >= since) out.push([file, session]); } catch {} };
  for (const proj of fs.existsSync(PROJECTS) ? fs.readdirSync(PROJECTS) : []) {
    const dir = path.join(PROJECTS, proj);
    let names; try { names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names) {
      if (n.endsWith('.jsonl')) { add(path.join(dir, n), n.slice(0, -6)); continue; }
      const sub = path.join(dir, n, 'subagents');
      if (fs.existsSync(sub)) for (const f of fs.readdirSync(sub)) if (f.endsWith('.jsonl')) add(path.join(sub, f), n);
    }
  }
  return out;
}

function eat(st, text) {
  const lines = (st.carry + text).split('\n');
  st.carry = lines.pop();
  for (const line of lines) {
    if (!line.includes('"output_tokens"')) continue; // skip tool results, images, attachments cheaply
    let row; try { row = JSON.parse(line); } catch { continue; }
    const msg = row.message;
    if (row.type !== 'assistant' || !msg?.usage || !row.timestamp) continue;
    const key = msg.id || row.uuid; // one API reply is written as several rows: count it once
    if (st.seen.has(key)) continue;
    st.seen.add(key);
    st.entries.push({ t: Date.parse(row.timestamp), cost: cost(msg.model, msg.usage) });
  }
}

async function readNew(file, session) {
  const st = files.get(file) || { offset: 0, carry: '', session, seen: new Set(), entries: [] };
  files.set(file, st);
  const { size } = await fs.promises.stat(file);
  if (size < st.offset) Object.assign(st, { offset: 0, carry: '', seen: new Set(), entries: [] }); // rewritten
  if (size === st.offset) return;
  const fh = await fs.promises.open(file, 'r');
  try {
    while (st.offset < size) {
      const buf = Buffer.alloc(Math.min(CHUNK, size - st.offset));
      const { bytesRead } = await fh.read(buf, 0, buf.length, st.offset);
      if (!bytesRead) break;
      st.offset += bytesRead;
      eat(st, buf.toString('utf8', 0, bytesRead));
    }
  } finally { await fh.close(); }
}

/** Reads what was appended since the last scan. Safe to call often; overlapping calls are skipped. */
export async function scanUsage() {
  if (scanning) return;
  scanning = true;
  try {
    const since = Date.now() - WEEK_MS - 3600e3;
    for (const [file, session] of transcripts(since)) { try { await readNew(file, session); } catch {} }
    for (const st of files.values()) st.entries = st.entries.filter((e) => e.t >= since);
    ready = true;
  } finally { scanning = false; }
}

function readLimits() {
  try { return JSON.parse(fs.readFileSync(USAGE_CACHE, 'utf8')).data || null; } catch { return null; }
}

/** Window start from the limit's reset time (reset - length), or a rolling window when unknown. */
const windowStart = (limit, len) => (limit?.resets_at ? Date.parse(limit.resets_at) - len : Date.now() - len);
const pctOf = (limit) => limit?.utilization_precise ?? limit?.utilization ?? null;

/**
 * Per-session estimate: { ready, account: {five, week, fiveResetsAt, weekResetsAt}, bySession: {id: {five, week, fiveShare, weekShare}} }.
 * five/week are percent-of-limit (null when the account numbers are unknown); *Share is the session's share of all use (0..1).
 */
export function usageShares(sessionIds) {
  const lim = readLimits();
  const f0 = windowStart(lim?.five_hour, FIVE_H_MS), w0 = windowStart(lim?.seven_day, WEEK_MS);
  let fTot = 0, wTot = 0;
  const per = new Map();
  for (const st of files.values()) {
    let f = 0, w = 0;
    for (const e of st.entries) { if (e.t >= w0) w += e.cost; if (e.t >= f0) f += e.cost; }
    fTot += f; wTot += w;
    const p = per.get(st.session) || { f: 0, w: 0 };
    p.f += f; p.w += w; per.set(st.session, p);
  }
  const fPct = pctOf(lim?.five_hour), wPct = pctOf(lim?.seven_day);
  const bySession = {};
  for (const id of sessionIds) {
    const p = per.get(id) || { f: 0, w: 0 };
    const fiveShare = fTot ? p.f / fTot : 0, weekShare = wTot ? p.w / wTot : 0;
    bySession[id] = {
      fiveShare, weekShare,
      five: fPct == null ? null : fPct * fiveShare,
      week: wPct == null ? null : wPct * weekShare,
    };
  }
  return {
    ready,
    account: { five: fPct, week: wPct, fiveResetsAt: lim?.five_hour?.resets_at || null, weekResetsAt: lim?.seven_day?.resets_at || null },
    bySession,
  };
}
