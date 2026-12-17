// Main Claude Code sessions (~/.claude/projects/<project>/<session>.jsonl) for the monitor page:
// what each recently active session is doing, without subagents. Transcripts can be ~100 MB, so only
// the tail of each file is read, and the result is cached by file mtime. Read-only.
import fs from 'node:fs';
import path from 'node:path';

const RUNNING_IF_TOUCHED_MS = 90_000;
const TAIL_BYTES = 512 * 1024;
const cache = new Map(); // file -> { mtimeMs, summary }

/** Last `bytes` of a file as complete JSONL rows (the first, partial line is dropped). */
function tailRows(file, size, bytes = TAIL_BYTES) {
  const start = Math.max(0, size - bytes);
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift();
    const rows = [];
    for (const l of lines) { if (l) try { rows.push(JSON.parse(l)); } catch { /* torn line */ } }
    return rows;
  } finally { fs.closeSync(fd); }
}

const oneLine = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function describeTool(name, input = {}) {
  const pick = input.description || input.file_path || input.command || input.url || input.prompt
    || Object.values(input).find((v) => typeof v === 'string') || '';
  return `${name.replace(/^mcp__.+?__/, '')}: ${oneLine(pick, 140)}`;
}

function summarize(file, size, mtimeMs) {
  const rows = tailRows(file, size);
  let title = '', prompt = '', cwd = '', model = '', context = 0, lastAt = null, lastText = '', waiting = false;
  const steps = [];
  for (const row of rows) {
    if (row.type === 'ai-title' || row.type === 'custom-title') title = row.customTitle || row.aiTitle || title;
    if (row.type === 'last-prompt' && row.lastPrompt) prompt = row.lastPrompt;
    if (row.cwd) cwd = row.cwd;
    if (row.timestamp && (row.type === 'user' || row.type === 'assistant')) lastAt = row.timestamp;
    const msg = row.message;
    if (row.type === 'user' && typeof msg?.content === 'string') waiting = false; // a new prompt starts a turn
    if (row.type !== 'assistant' || !msg) continue;
    model = msg.model || model;
    const u = msg.usage || {};
    context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) || context;
    const parts = Array.isArray(msg.content) ? msg.content : [];
    for (const t of parts) if (t.type === 'tool_use') steps.push({ at: row.timestamp, text: describeTool(t.name, t.input) });
    const text = parts.filter((c) => c.type === 'text').map((c) => c.text).join(' ').trim();
    if (text) lastText = text;
    waiting = msg.stop_reason === 'end_turn' && !parts.some((c) => c.type === 'tool_use');
  }
  const id = path.basename(file, '.jsonl');
  return {
    id, title: title || id.slice(0, 8), prompt: oneLine(prompt, 200), cwd, model, context, lastAt,
    // 'waiting' = turn ended, waiting for the user; 'running' = mid-turn and written in the last 90 s; 'idle' = quiet mid-turn.
    status: waiting ? 'waiting' : Date.now() - mtimeMs < RUNNING_IF_TOUCHED_MS ? 'running' : 'idle',
    lastText: oneLine(lastText, 400),
    steps: steps.slice(-10).reverse(),
  };
}

/** Main sessions of the project touched in the last `withinMinutes`, newest first. */
export function listSessions(projectDir, withinMinutes = 30) {
  const cutoff = Date.now() - withinMinutes * 60_000;
  const out = [];
  for (const f of fs.existsSync(projectDir) ? fs.readdirSync(projectDir) : []) {
    if (!f.endsWith('.jsonl')) continue;
    const file = path.join(projectDir, f);
    const { mtimeMs, size } = fs.statSync(file);
    if (mtimeMs < cutoff) continue;
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === mtimeMs) { out.push(hit.summary); continue; }
    try {
      const summary = summarize(file, size, mtimeMs);
      cache.set(file, { mtimeMs, summary });
      out.push(summary);
    } catch { /* file rotated or unreadable this tick */ }
  }
  return out.sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
}
